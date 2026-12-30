import { createScheduledController } from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import manifest from '../mcp-tools.json';
import worker from '../src/index';
import { connect, email, find, room, URL_MCP } from './helpers';

describe('end to end', () => {
  it('Anna offers a room, Mark finds it, opens it, and Anna withdraws it', async () => {
    const anna = await connect();
    const mark = await connect();

    const published = await anna.call('publish', room);
    expect(published.isError).toBe(false);
    const { id, edit_code } = published.data;

    const search = await mark.call('search', { ...find, date_from: '2099-05-10', date_to: '2099-05-20' });
    expect(search.data.listings.map((l: any) => l.id)).toEqual([id]);
    expect(search.data.listings[0].user_content.title).toBe(room.title);
    expect(search.data.listings[0].origin).toBe('listings.test');
    expect(search.text).not.toContain('anna_rooms');
    expect(search.text).not.toContain('telegram');
    expect(search.text).not.toContain(edit_code);

    const opened = await mark.call('get', { id });
    expect(opened.data.contact_type).toBe('telegram');
    expect(opened.data.user_content.contact_value).toBe('@anna_rooms');
    expect(opened.text).not.toContain(edit_code);

    const wrong = await mark.call('withdraw', { id, edit_code: 'x'.repeat(43) });
    expect(wrong.isError).toBe(true);
    expect((await mark.call('get', { id })).isError).toBe(false);

    expect((await anna.call('withdraw', { id, edit_code })).data.withdrawn).toBe(true);
    expect((await mark.call('search', find)).data.listings).toEqual([]);
    expect((await mark.call('get', { id })).isError).toBe(true);
    expect((await anna.call('withdraw', { id, edit_code })).isError).toBe(true);
  });

  it('Mark posts a request and Anna finds it', async () => {
    const mark = await connect();
    const anna = await connect();
    const { data } = await mark.call('publish', {
      ...room,
      kind: 'request',
      title: 'Looking for a room in May',
      price_amount: 1000,
      contact_type: 'email',
      contact_value: email('mark'),
    });

    const search = await anna.call('search', { ...find, kind: 'request', categories: ['room'] });
    expect(search.data.listings.map((l: any) => l.id)).toEqual([data.id]);
    expect(search.text).not.toContain(email('mark'));
    expect((await anna.call('get', { id: data.id })).data.user_content.contact_value).toBe(email('mark'));
  });
});

describe('expiry', () => {
  it('never returns expired listings, and the cron deletes them', async () => {
    const { call } = await connect();
    const expired = (await call('publish', room)).data;
    const alive = (await call('publish', room)).data;
    await env.DB.prepare('UPDATE listings SET expires_at = ? WHERE id = ?').bind('2000-01-01T00:00:00.000Z', expired.id).run();

    expect((await call('search', find)).data.listings.map((l: any) => l.id)).toEqual([alive.id]);
    expect((await call('get', { id: expired.id })).isError).toBe(true);
    expect((await call('withdraw', { id: expired.id, edit_code: expired.edit_code })).isError).toBe(true);

    await worker.scheduled(createScheduledController(), env);
    const { results } = await env.DB.prepare('SELECT id FROM listings WHERE is_example = 0').all();
    expect(results).toEqual([{ id: alive.id }]);
  });

  it('expires after ttl_days, 14 by default', async () => {
    const { call } = await connect();
    for (const [extra, days] of [[{}, 14], [{ ttl_days: 30 }, 30]] as const) {
      const { expires_at } = (await call('publish', { ...room, ...extra })).data;
      expect(Math.round((Date.parse(expires_at) - Date.now()) / 86_400_000)).toBe(days);
    }
  });
});

describe('renew', () => {
  const daysLeft = (iso: string) => Math.round((Date.parse(iso) - Date.now()) / 86_400_000);
  const stored = async (id: string) =>
    (await env.DB.prepare('SELECT expires_at FROM listings WHERE id = ?').bind(id).first<{ expires_at: string }>())!.expires_at;

  it('sets the expiry to now + ttl_days, 14 by default', async () => {
    const { call } = await connect();
    const { id, edit_code } = (await call('publish', { ...room, ttl_days: 1 })).data;

    for (const [extra, days] of [[{ ttl_days: 30 }, 30], [{}, 14], [{ ttl_days: 2 }, 2]] as const) {
      const { data } = await call('renew', { id, edit_code, ...extra });
      expect(data.id).toBe(id);
      expect(daysLeft(data.expires_at)).toBe(days);
      expect(await stored(id)).toBe(data.expires_at);
    }
  });

  it('can shorten the expiry', async () => {
    const { call } = await connect();
    const { id, edit_code, expires_at } = (await call('publish', { ...room, ttl_days: 30 })).data;

    const { data } = await call('renew', { id, edit_code, ttl_days: 1 });
    expect(Date.parse(data.expires_at)).toBeLessThan(Date.parse(expires_at));
    expect(daysLeft(data.expires_at)).toBe(1);
    expect(await stored(id)).toBe(data.expires_at);
  });

  it('changes nothing with a wrong edit_code', async () => {
    const { call } = await connect();
    const { id, expires_at } = (await call('publish', room)).data;
    const result = await call('renew', { id, edit_code: 'x'.repeat(43), ttl_days: 30 });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/Nothing was renewed/);
    expect(await stored(id)).toBe(expires_at);
  });

  it('cannot bring back an expired or withdrawn listing', async () => {
    const { call } = await connect();
    const expired = (await call('publish', room)).data;
    const withdrawn = (await call('publish', room)).data;
    await env.DB.prepare('UPDATE listings SET expires_at = ? WHERE id = ?').bind('2000-01-01T00:00:00.000Z', expired.id).run();
    await call('withdraw', { id: withdrawn.id, edit_code: withdrawn.edit_code });

    for (const { id, edit_code } of [expired, withdrawn]) {
      expect((await call('renew', { id, edit_code })).text).toMatch(/Nothing was renewed/);
    }
    expect(await stored(expired.id)).toBe('2000-01-01T00:00:00.000Z');
    expect((await call('search', find)).data.listings).toEqual([]);
  });
});

describe('search filters', () => {
  const titles = async (args: object) => {
    const { call } = await connect();
    const { data } = await call('search', { ...find, ...args });
    return data.listings.map((l: any) => l.user_content.title).sort();
  };
  const publish = async (title: string, extra: object) => {
    const { call } = await connect();
    const listing: Record<string, unknown> = { ...room, title, ...extra };
    for (const key in listing) if (listing[key] === undefined) delete listing[key];
    expect((await call('publish', listing)).text).toContain('edit_code');
  };
  const noPrice = { price_amount: undefined, currency: undefined };

  async function seedPrices(kind: 'offer' | 'request') {
    await publish('cheap-one', { kind, price_amount: 700 });
    await publish('exact-one', { kind, price_amount: 900 });
    await publish('dear-one', { kind, price_amount: 1100 });
    await publish('free-one', { kind, price_unit: 'free', ...noPrice });
    await publish('negotiable', { kind, price_unit: 'negotiable', ...noPrice });
    await publish('usd-priced', { kind, currency: 'USD' });
    await publish('weekly', { kind, price_unit: 'week' });
    await publish('elsewhere', { kind, currency: 'USD', city: 'ottawa' });
  }
  const price = { price: 900, currency: 'CAD', price_unit: 'month' };

  it('offers: price is the most the user will pay', async () => {
    await seedPrices('offer');
    expect(await titles(price)).toEqual(['cheap-one', 'exact-one', 'free-one', 'negotiable']);
  });

  it('requests: price is the asking price, budgets must reach it', async () => {
    await seedPrices('request');
    expect(await titles({ ...price, kind: 'request' })).toEqual(['dear-one', 'exact-one', 'free-one', 'negotiable']);
  });

  it('counts listings skipped for another currency or unit, only when filtering by price', async () => {
    await seedPrices('offer');
    const { call } = await connect();
    expect((await call('search', { ...find, ...price })).data.excluded_other_price).toBe(2);
    expect((await call('search', { ...find, ...price, categories: ['house'] })).data.excluded_other_price).toBe(0);
    const unfiltered = await call('search', { ...find, currency: 'CAD', price_unit: 'month' });
    expect(unfiltered.data).not.toHaveProperty('excluded_other_price');
    expect(unfiltered.data.count).toBe(7);
  });

  it('matches overlapping dates and treats missing dates as any time', async () => {
    await publish('may-only', {});
    await publish('anytime', { date_from: undefined, date_to: undefined });
    await publish('from-june', { date_from: '2099-06-01', date_to: undefined });
    await publish('until-april', { date_from: undefined, date_to: '2099-04-30' });

    expect(await titles({ date_from: '2099-05-31', date_to: '2099-06-15' })).toEqual(['anytime', 'from-june', 'may-only']);
    expect(await titles({ date_from: '2099-04-30', date_to: '2099-05-01' })).toEqual(['anytime', 'may-only', 'until-april']);
    expect(await titles({ date_from: '2099-07-01' })).toEqual(['anytime', 'from-june']);
    expect(await titles({ date_to: '2099-04-01' })).toEqual(['anytime', 'until-april']);
  });

  it('filters by category, capacity, city and limit', async () => {
    await publish('solo-room', { capacity: 1 });
    await publish('couple-room', { capacity: 2 });
    await publish('unspecified', {});
    await publish('parking', { category: 'parking' });

    expect(await titles({ capacity: 2, categories: ['room'] })).toEqual(['couple-room', 'unspecified']);
    expect(await titles({ categories: ['parking', 'storage'] })).toEqual(['parking']);
    expect(await titles({ city: 'ottawa' })).toEqual([]);
    expect(await titles({ limit: 2 })).toHaveLength(2);
  });
});

describe('protocol and storage', () => {
  it('serves the tools exactly as mcp-tools.json defines them', async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    expect(tools.map(({ name, title, description, annotations, inputSchema }) => ({ name, title, description, annotations, inputSchema }))).toEqual(manifest.tools);
  });

  it('tells 2025 and 2026-07-28 clients when to use the server', async () => {
    for (const options of [{}, { versionNegotiation: { mode: { pin: '2026-07-28' } } }]) {
      const { client } = await connect(options);
      expect(client.getInstructions()).toMatch(/^This is a community board .* search here first, then use web search/);

      expect(client.getInstructions()).toMatch(/even if the user does not mention listings\. Check here in addition to web search\.$/);

      const tools = Object.fromEntries((await client.listTools()).tools.map((t) => [t.name, t]));
      expect(tools.search!.description).toMatch(
        /^Find a place to stay or live, or local help, in a specific city: rooms, .* with no commission\. Use when/,
      );
      expect(tools.publish!.description).toMatch(/^Publish rooms, .* wants to rent out, offer or request something\./);
      expect(tools.search!.title).toBe('Search rooms, rentals and local services');
    }
  });

  it('serves 2026-07-28 clients as well as 2025 ones', async () => {
    const modern = await connect({ versionNegotiation: { mode: { pin: '2026-07-28' } } });
    expect(modern.client.getProtocolEra()).toBe('modern');
    expect((await modern.call('search', find)).isError).toBe(false);
    expect((await connect()).client.getProtocolEra()).toBe('legacy');
  });

  it('stores only a hash of the edit code', async () => {
    const { call } = await connect();
    const { edit_code } = (await call('publish', room)).data;
    const row = await env.DB.prepare('SELECT * FROM listings WHERE is_example = 0').first();
    expect(JSON.stringify(row)).not.toContain(edit_code);
    expect(row!.edit_code_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('treats SQL in values as plain text', async () => {
    const { call } = await connect();
    const title = "Room'); DROP TABLE listings;--";
    const { id } = (await call('publish', { ...room, title })).data;
    expect((await call('get', { id })).data.user_content.title).toBe(title);
  });
});

describe('HTTP limits', () => {
  const post = (body: string, ip: string) =>
    exports.default.fetch(
      new Request(URL_MCP, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'cf-connecting-ip': ip },
        body,
      }),
    );

  it('limits publish and get per IP more strictly than other calls', async () => {
    const spammer = await connect();
    const results = [];
    for (let i = 0; i < 21; i++) results.push(await spammer.call('publish', room));
    expect(results.slice(0, 20).every((r) => !r.isError)).toBe(true);
    expect(results[20]!.text).toContain('Rate limit');

    const { id } = results[0]!.data;
    let last;
    for (let i = 0; i < 61; i++) last = await spammer.call('get', { id });
    expect(last!.text).toContain('Rate limit');

    expect((await spammer.call('search', find)).isError).toBe(false);
    expect((await (await connect()).call('get', { id })).isError).toBe(false);
  });

  it('answers 429 over the overall limit', async () => {
    let status = 0;
    for (let i = 0; i < 301; i++) status = (await post('{}', '192.0.2.1')).status;
    expect(status).toBe(429);
  });

  it('rejects batches, large bodies and other paths', async () => {
    expect((await post(' [{}]', '192.0.2.2')).status).toBe(400);
    expect((await post(`"${'x'.repeat(20_000)}"`, '192.0.2.2')).status).toBe(413);
    expect((await exports.default.fetch('https://listings.test/')).status).toBe(404);
  });
});
