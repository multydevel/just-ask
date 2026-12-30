import { createScheduledController } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import manifest from '../mcp-tools.json';
import { DEMO_MESSAGE, DEMO_NOTICE, REPLACED } from '../src/demo';
import worker from '../src/index';
import { connect, email, find, room } from './helpers';

const demo = (vars: Record<string, string | undefined> = {}) => connect({}, { DEMO_MODE: 'true', ...vars });
const hoursLeft = (iso: string) => (Date.parse(iso) - Date.now()) / 3_600_000;
const SECRET = email('real.person');
const real = { ...room, contact_type: 'email', contact_value: SECRET };
const count = async (where = 'is_example = 0') =>
  (await env.DB.prepare(`SELECT COUNT(*) AS n FROM listings WHERE ${where}`).first<{ n: number }>())!.n;

/** Inserts `n` live user listings directly. */
const fill = (n: number) =>
  env.DB.prepare(
    `WITH RECURSIVE i(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM i WHERE n < ?)
     INSERT INTO listings (id, origin, edit_code_hash, kind, category, country, city, title, price_unit,
       contact_type, contact_value, created_at, expires_at)
     SELECT 'fill-' || n, 'test', '', 'offer', 'other', 'CA', 'ottawa', 'Filler', 'free', 'other', 'demo-contact',
       '2026-01-01T00:00:00.000Z', '2999-01-01T00:00:00.000Z' FROM i`,
  )
    .bind(n)
    .run();

describe('contacts', () => {
  it('are never stored or returned', async () => {
    const { call } = await demo();
    const published = await call('publish', real);
    const row = await env.DB.prepare('SELECT * FROM listings WHERE is_example = 0').first();
    expect(row).toMatchObject({ contact_type: 'other', contact_value: 'demo-contact' });
    expect(JSON.stringify(row)).not.toContain(SECRET);

    const opened = await call('get', { id: published.data.id });
    expect(opened.data.contact_type).toBe('other');
    expect(opened.data.user_content.contact_value).toBe('demo-contact');
    expect(published.text + opened.text + (await call('search', find)).text).not.toContain(SECRET);
  });

  it('of a row stored before demo mode are not returned', async () => {
    const { id } = (await (await connect()).call('publish', real)).data;
    const opened = await (await demo()).call('get', { id });
    expect(opened.data.user_content.contact_value).toBe('demo-contact');
    expect(opened.data.contact_type).toBe('other');
    expect(opened.text).not.toContain(SECRET);
  });
});

describe('lifetime', () => {
  it('is capped under 24 hours for publish and renew, and the reply says why', async () => {
    const { call } = await demo();
    for (const extra of [{}, { ttl_days: 1 }, { ttl_days: 30 }]) {
      const published = (await call('publish', { ...room, ...extra })).data;
      const renewed = (await call('renew', { id: published.id, edit_code: published.edit_code, ...extra })).data;
      for (const data of [published, renewed]) {
        expect(hoursLeft(data.expires_at)).toBeGreaterThan(22.9);
        expect(hoursLeft(data.expires_at)).toBeLessThanOrEqual(23);
        expect(data.expiry_reason).toMatch(/at most 23 hours/);
      }
    }
  });
});

describe('the 500 listing limit', () => {
  it('rejects the 501st user listing; examples and expired listings do not count', async () => {
    await fill(499);
    const { call } = await demo();
    expect((await call('publish', room)).isError).toBe(false);
    const full = await call('publish', room);
    expect(full.isError).toBe(true);
    expect(full.text).toMatch(/board is full/);
    expect(await count()).toBe(500);

    await env.DB.prepare("UPDATE listings SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = 'fill-1'").run();
    expect((await call('publish', room)).isError).toBe(false);
  });

  it('does not apply to a normal deployment', async () => {
    await fill(500);
    expect((await (await connect()).call('publish', room)).isError).toBe(false);
  });
});

describe('examples', () => {
  const seeded = () => count('is_example = 1');

  it('give a first search results, and match the requested cases', async () => {
    const { call } = await demo();
    const titles = async (args: object) =>
      (await call('search', { ...find, ...args })).data.listings.map((l: any) => l.user_content.title);
    const night = { price: 70, currency: 'CAD', price_unit: 'night' };

    expect(await titles(night)).toContain('[Example] Bright room near Spadina station');
    expect(await titles({ ...night, kind: 'request', price: 60 })).toContain('[Example] Looking for a room, up to 70 CAD a night');
    expect(await titles({ categories: ['repair'] })).toEqual(['[Example] Plumber free this week']);
    expect(await titles({ categories: ['beauty'] })).toHaveLength(1);
    expect(await titles({ categories: ['art_and_handmade'] })).toEqual(['[Example] Landscape painting for sale']);
    expect(await titles({ city: 'montreal' })).toHaveLength(1);
    expect(await titles({ city: 'new-york', country: 'US' })).toHaveLength(1);

    expect(await seeded()).toBe(12);
    expect(await count("is_example = 1 AND (title NOT LIKE '[Example]%' OR date_from IS NOT NULL OR date_to IS NOT NULL)")).toBe(0);
  });

  it('survive the cron job and cannot be withdrawn or renewed', async () => {
    const { call } = await demo();
    const [listing] = (await call('search', find)).data.listings;
    const code = 'k'.repeat(43);
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code))), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('');
    // Even someone holding a valid code must not be able to change an example.
    await env.DB.prepare('UPDATE listings SET edit_code_hash = ? WHERE id = ?').bind(hash, listing.id).run();

    expect((await call('withdraw', { id: listing.id, edit_code: code })).isError).toBe(true);
    expect((await call('renew', { id: listing.id, edit_code: code })).isError).toBe(true);
    await env.DB.prepare("UPDATE listings SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?").bind(listing.id).run();
    await worker.scheduled(createScheduledController(), env);
    expect(await seeded()).toBe(12);
    await env.DB.prepare("UPDATE listings SET expires_at = '9999-12-31T00:00:00.000Z' WHERE id = ?").bind(listing.id).run();
  });

  it('are hidden when demo mode is off', async () => {
    const { call } = await connect();
    expect((await call('search', find)).data.listings).toEqual([]);
    expect((await call('get', { id: '00000000-0000-4000-8000-000000000001' })).isError).toBe(true);
  });
});

describe('the migration', () => {
  it('overwrites old contacts and shortens old expiries', async () => {
    await (await connect()).call('publish', { ...real, ttl_days: 30 });
    const updates = env.TEST_MIGRATIONS[1]!.queries.filter((q) => /^\s*(--.*\n\s*)*UPDATE/.test(q));
    expect(updates).toHaveLength(2);
    for (const query of updates) await env.DB.prepare(query).run();

    const row = (await env.DB.prepare('SELECT * FROM listings WHERE is_example = 0').first<any>())!;
    expect(row.contact_value).toBe('demo-contact');
    expect(row.expires_at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    expect(hoursLeft(row.expires_at)).toBeGreaterThan(22.9);
    expect(hoursLeft(row.expires_at)).toBeLessThanOrEqual(23);
  });
});

describe('demo notice', () => {
  it('is in the instructions, every tool description and the results', async () => {
    const { client, call } = await demo();
    expect(client.getInstructions()).toContain(DEMO_MESSAGE);
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(5);
    for (const tool of tools) expect(tool.description).toContain(DEMO_MESSAGE);

    const published = await call('publish', room);
    for (const result of [published, await call('search', find), await call('get', { id: published.data.id })]) {
      expect(result.data.demo_notice).toBe(DEMO_MESSAGE);
    }
  });

  it('asks for one short sentence, then the listings', () => {
    expect(DEMO_MESSAGE.startsWith(`${DEMO_NOTICE} Tell the user this in one short sentence, then still show`)).toBe(true);
    expect(DEMO_MESSAGE).toContain('including the [Example] ones, with title, price and area.');
    expect(DEMO_MESSAGE).toMatch(/Offer to open a listing, or to post a notice\.$/);
  });

  it('comes with tool text that does not ask for a contact', async () => {
    // Every sentence to be replaced must still exist in mcp-tools.json.
    for (const [name, pairs] of Object.entries(REPLACED)) {
      for (const [from] of pairs) expect(manifest.tools.find((t) => t.name === name)!.description).toContain(from);
    }
    const tools = (await (await demo()).client.listTools()).tools;
    const publish = tools.find((t) => t.name === 'publish')!;
    expect(publish.description).toContain('Do not ask the user for a contact');
    expect(publish.description).not.toContain('contact will be publicly visible');
    expect((publish.inputSchema.properties as any).contact_value.description).toMatch(/demo-contact/);
  });

  it('is absent from a normal deployment', async () => {
    const { client, call } = await connect();
    expect(client.getInstructions()).not.toContain('Educational demo');
    expect(JSON.stringify(await client.listTools())).not.toContain('Educational demo');
    expect((await call('search', find)).text).not.toContain('Educational demo');
  });
});

describe('demo mode default', () => {
  it.each([undefined, '', 'False', 'no'])('is on when DEMO_MODE is %j', async (value) => {
    const { client, call } = await connect({}, { DEMO_MODE: value });
    expect(client.getInstructions()).toContain(DEMO_NOTICE);
    await call('publish', real);
    expect(await count("contact_value <> 'demo-contact'")).toBe(0);
  });
});

describe('PAUSED', () => {
  let listing: { id: string; edit_code: string };
  beforeEach(async () => {
    listing = (await (await demo()).call('publish', room)).data;
  });

  it('stops publish and renew, while search, get and withdraw keep working', async () => {
    const { call } = await demo({ PAUSED: 'true' });
    for (const result of [await call('publish', room), await call('renew', { id: listing.id, edit_code: listing.edit_code })]) {
      expect(result.isError).toBe(true);
      expect(result.text).toMatch(/Publishing is paused/);
    }
    expect(await count()).toBe(1);
    expect((await call('search', find)).isError).toBe(false);
    expect((await call('get', { id: listing.id })).isError).toBe(false);
    expect((await call('withdraw', { id: listing.id, edit_code: listing.edit_code })).data.withdrawn).toBe(true);
  });
});
