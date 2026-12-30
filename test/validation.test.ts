import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { findContact } from '../src/contacts';
import { connect, email, find, room } from './helpers';

const id = '123e4567-e89b-12d3-a456-426614174000';
const code = 'c'.repeat(43);

/** `undefined` removes a field. */
const merge = (base: object, change: object) =>
  Object.fromEntries(Object.entries({ ...base, ...change }).filter(([, v]) => v !== undefined));

async function expectRejected(tool: string, args: Record<string, unknown>, message: RegExp) {
  const { call } = await connect();
  const result = await call(tool, args);
  expect(result.isError).toBe(true);
  expect(result.text).toMatch(message);
}

describe('publish validation', () => {
  it.each<[string, object, RegExp]>([
    ...['kind', 'category', 'country', 'city', 'title', 'price_unit', 'contact_type', 'contact_value'].map(
      (field): [string, object, RegExp] => [`missing ${field}`, { [field]: undefined }, new RegExp(`${field}: required`)],
    ),
    ['unknown field', { phone: '1' }, /phone: unknown field/],
    ['kind enum', { kind: 'sale' }, /kind: .*Allowed values: offer, request/],
    ['category enum', { category: 'car' }, /category: /],
    ['country pattern', { country: 'Canada' }, /country: .*ISO 3166/],
    ['city pattern', { city: 'New York' }, /city: /],
    ['city length', { city: 'a'.repeat(61) }, /city: /],
    ['area length', { area: 'a'.repeat(61) }, /area: /],
    ['title too short', { title: 'Room' }, /title: /],
    ['title too long', { title: 'a'.repeat(81) }, /title: /],
    ['title type', { title: 12345 }, /title: /],
    ['description length', { description: 'a'.repeat(601) }, /description: /],
    ['language pattern', { language: 'eng' }, /language: /],
    ['negative price', { price_amount: -1 }, /price_amount: /],
    ['price as text', { price_amount: '900' }, /price_amount: /],
    ['currency pattern', { currency: 'cad' }, /currency: /],
    ['price_unit enum', { price_unit: 'year' }, /price_unit: /],
    ['date format', { date_from: '01.05.2099' }, /date_from: /],
    ['impossible date', { date_to: '2099-02-30' }, /date_to: /],
    ['capacity low', { capacity: 0 }, /capacity: /],
    ['capacity high', { capacity: 51 }, /capacity: /],
    ['capacity fraction', { capacity: 1.5 }, /capacity: /],
    ['unknown feature', { features: ['pool'] }, /features: .*Allowed values/],
    ['repeated feature', { features: ['wifi', 'wifi'] }, /features: /],
    ['contact_type enum', { contact_type: 'fax' }, /contact_type: /],
    ['contact too short', { contact_value: 'ab' }, /contact_value: /],
    ['contact too long', { contact_value: 'a'.repeat(121) }, /contact_value: /],
    ['ttl low', { ttl_days: 0 }, /ttl_days: /],
    ['ttl high', { ttl_days: 31 }, /ttl_days: /],
    ['amount without currency', { currency: undefined }, /both are required/],
    ['currency without amount', { price_amount: undefined }, /both are required/],
    ['no price for a monthly listing', { price_amount: undefined, currency: undefined }, /both are required/],
    ['amount on a free listing', { price_unit: 'free' }, /omit both/],
    ['currency on a negotiable listing', { price_unit: 'negotiable', price_amount: undefined }, /omit both/],
    ['date_to before date_from', { date_to: '2099-04-30' }, /must not be before/],
    ['contact in title', { title: 'Room, write @anna_rooms' }, /title: seems to contain an @handle/],
    ['contact in description', { description: 'Call 416-555-0199' }, /description: seems to contain a phone number/],
    ['contact in area', { area: email('anna') }, /area: seems to contain an email/],
  ])('rejects %s', async (_name, change, message) => {
    await expectRejected('publish', merge(room, change), message);
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM listings WHERE is_example = 0').first())!.n).toBe(0);
  });

  it('accepts one-day listings and every optional field', async () => {
    const { call } = await connect();
    const result = await call('publish', {
      ...room,
      area: 'Ossington',
      description: 'Сдаю с 01.05.2099 по 31.05.2099, 900 CAD, дом 1985 года, 12 м²',
      language: 'ru',
      date_to: room.date_from,
      capacity: 2,
      features: ['furnished', 'wifi'],
      ttl_days: 1,
    });
    expect(result.isError).toBe(false);
  });
});

describe('search, get, withdraw and renew validation', () => {
  it.each<[string, object, RegExp]>([
    ['missing kind', { kind: undefined }, /kind: required/],
    ['missing country', { country: undefined }, /country: required/],
    ['missing city', { city: undefined }, /city: required/],
    ['old price_max name', { price_max: 5 }, /price_max: unknown field/],
    ['empty categories', { categories: [] }, /categories: /],
    ['repeated categories', { categories: ['room', 'room'] }, /categories: /],
    ['price without currency', { price: 5, price_unit: 'month' }, /requires currency and price_unit/],
    ['price without price_unit', { price: 5, currency: 'CAD' }, /requires currency and price_unit/],
    ['free as price_unit', { price_unit: 'free' }, /price_unit: /],
    ['negative price', { price: -1 }, /price: /],
    ['date_to before date_from', { date_from: '2099-05-02', date_to: '2099-05-01' }, /must not be before/],
    ['bad date', { date_from: 'May' }, /date_from: /],
    ['capacity', { capacity: 0 }, /capacity: /],
    ['limit', { limit: 21 }, /limit: /],
  ])('search rejects %s', async (_name, change, message) => {
    await expectRejected('search', merge(find, change), message);
  });

  it.each<[string, string, Record<string, unknown>, RegExp]>([
    ['missing id', 'get', {}, /id: required/],
    ['bad id', 'get', { id: '42' }, /id: .*uuid/],
    ['extra field', 'get', { id, x: 1 }, /x: unknown field/],
    ['missing edit_code', 'withdraw', { id }, /edit_code: required/],
    ['short edit_code', 'withdraw', { id, edit_code: 'short' }, /edit_code: /],
    ['long edit_code', 'withdraw', { id, edit_code: 'c'.repeat(65) }, /edit_code: /],
    ['bad id on withdraw', 'withdraw', { id: '42', edit_code: code }, /id: /],
    ['missing id', 'renew', { edit_code: code }, /id: required/],
    ['missing edit_code', 'renew', { id }, /edit_code: required/],
    ['bad id', 'renew', { id: '42', edit_code: code }, /id: /],
    ['short edit_code', 'renew', { id, edit_code: 'short' }, /edit_code: /],
    ['ttl low', 'renew', { id, edit_code: code, ttl_days: 0 }, /ttl_days: /],
    ['ttl high', 'renew', { id, edit_code: code, ttl_days: 31 }, /ttl_days: /],
    ['ttl fraction', 'renew', { id, edit_code: code, ttl_days: 1.5 }, /ttl_days: /],
    ['extra field', 'renew', { id, edit_code: code, x: 1 }, /x: unknown field/],
  ])('rejects %s (%s)', async (_name, tool, args, message) => {
    await expectRejected(tool, args, message);
  });
});

describe('contact detection', () => {
  it.each([
    email('anna'),
    `пишите на ${email('anna.k', 'mail.ru')}`,
    'https://example.org/room',
    'www.myrooms',
    't.me/anna_rooms',
    'see myrooms.ca for photos',
    'telegram @anna_rooms',
    '+1 (416) 555-0199',
    '416-555-0199',
    '(416) 555 0199',
    '4165550199',
    'звоните +7 916 123-45-67',
    'тел. 8 (916) 123-45-67',
    'тел.89161234567',
    'вайбер (067) 123-45-67',
    'домашний 555-12-34',
    '+380671234567',
  ])('finds a contact in %j', (text) => {
    expect(findContact(text)).not.toBeNull();
  });

  it.each([
    'Available 2099-05-01 to 2099-05-31',
    'May 1 - May 31, 2027',
    'Свободна с 01.05.2027 по 31.05.2027',
    'с 1.05 по 31.05, 2027 год',
    '01.05.2027-31.05.2027',
    '2026-2027 учебный год',
    'Дом 1985 года, ремонт в 2024',
    '$900/month, utilities 50-100',
    'Цена 1 500 000 рублей',
    'от 800 000 - 900 000 сум',
    '12 500,00 грн в месяц',
    '1,200,000 KZT',
    'Бюджет 25000-30000 руб.',
    'Комната 12 м², кухня 3.5 x 4 м, кровать 160x200',
    'Квартира 45,5 кв.м, 3/9 этаж',
    '2 bedrooms, 850 sq ft, unit built 2010',
    'Room @ 500 per month',
    'Метро 5-10 минут, 24/7, дом 7 к.2',
    'Уроки для 5-11 классов, 60 мин',
    'Near St.Clair and Yonge, e.g. 5 min walk',
  ])('allows %j', (text) => {
    expect(findContact(text)).toBeNull();
  });
});
