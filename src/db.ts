// All SQL lives here. Values are always bound as parameters, never concatenated.

export interface Listing {
  id: string;
  origin: string;
  kind: string;
  category: string;
  country: string;
  city: string;
  area: string | null;
  title: string;
  description: string | null;
  language: string | null;
  price_amount: number | null;
  currency: string | null;
  price_unit: string;
  date_from: string | null;
  date_to: string | null;
  capacity: number | null;
  features: string;
  created_at: string;
  expires_at: string;
}

export type ListingWithContact = Listing & { contact_type: string; contact_value: string };

export interface SearchFilters {
  kind: 'offer' | 'request';
  country: string;
  city: string;
  categories?: string[];
  price?: number;
  currency?: string;
  price_unit?: string;
  date_from?: string;
  date_to?: string;
  capacity?: number;
  limit?: number;
}

// Everything except contacts and the edit code hash.
const PUBLIC_COLUMNS = `id, origin, kind, category, country, city, area, title, description, language,
  price_amount, currency, price_unit, date_from, date_to, capacity, features, created_at, expires_at`;

const NO_AMOUNT = `price_unit IN ('free', 'negotiable')`;

// Seeded examples exist for the demo only, and nobody can change or delete them.
const NOT_EXAMPLE = 'is_example = 0';

/** Returns false, storing nothing, if `maxActive` user listings are already live. */
export async function insertListing(
  db: D1Database,
  row: ListingWithContact & { edit_code_hash: string },
  maxActive?: number,
): Promise<boolean> {
  const columns = Object.keys(row); // fixed by the caller's object literal, not by user input
  const values: unknown[] = Object.values(row);
  let sql = `INSERT INTO listings (${columns.join(', ')}) SELECT ${columns.map(() => '?').join(', ')}`;
  if (maxActive !== undefined) {
    // Counting and inserting in one statement, so simultaneous requests cannot go over the limit.
    sql += ` WHERE (SELECT COUNT(*) FROM listings WHERE ${NOT_EXAMPLE} AND expires_at > ?) < ?`;
    values.push(row.created_at, maxActive);
  }
  const { meta } = await db.prepare(sql).bind(...values).run();
  return meta.changes > 0;
}

export async function searchListings(db: D1Database, f: SearchFilters, now: string, examples: boolean) {
  const where = ['kind = ?', 'country = ?', 'city = ?', 'expires_at > ?'];
  const params: (string | number)[] = [f.kind, f.country, f.city, now];
  const and = (condition: string, ...values: (string | number)[]) => {
    where.push(condition);
    params.push(...values);
  };

  if (!examples) and(NOT_EXAMPLE);

  if (f.categories) and(`category IN (${f.categories.map(() => '?').join(', ')})`, ...f.categories);
  // Overlapping date ranges; a missing date on a listing means "any time".
  if (f.date_from) and('(date_to IS NULL OR date_to >= ?)', f.date_from);
  if (f.date_to) and('(date_from IS NULL OR date_from <= ?)', f.date_to);
  if (f.capacity) and('(capacity IS NULL OR capacity >= ?)', f.capacity);

  const select = (conditions: string[]) =>
    `SELECT ${PUBLIC_COLUMNS} FROM listings WHERE ${conditions.join(' AND ')} ORDER BY created_at DESC, id LIMIT ?`;
  const limit = f.limit ?? 20;

  if (f.price === undefined) {
    const { results } = await db.prepare(select(where)).bind(...params, limit).all<Listing>();
    return { listings: results };
  }

  // Looking for offers: price is a ceiling. Looking for requests: their budget must reach it.
  const compare = f.kind === 'offer' ? '<=' : '>=';
  const priced = `(${NO_AMOUNT} OR (currency = ? AND price_unit = ? AND price_amount ${compare} ?))`;
  const otherPrice = `NOT ${NO_AMOUNT} AND (currency <> ? OR price_unit <> ?)`;

  const [matches, excluded] = (await db.batch<any>([
    db.prepare(select([...where, priced])).bind(...params, f.currency, f.price_unit, f.price, limit),
    db
      .prepare(`SELECT COUNT(*) AS n FROM listings WHERE ${[...where, otherPrice].join(' AND ')}`)
      .bind(...params, f.currency, f.price_unit),
  ])) as [D1Result<any>, D1Result<any>];
  return { listings: matches.results as Listing[], excludedOtherPrice: excluded.results[0].n as number };
}

export function findListing(db: D1Database, id: string, now: string, examples: boolean) {
  const visible = examples ? '' : ` AND ${NOT_EXAMPLE}`;
  return db
    .prepare(`SELECT ${PUBLIC_COLUMNS}, contact_type, contact_value FROM listings WHERE id = ? AND expires_at > ?${visible}`)
    .bind(id, now)
    .first<ListingWithContact>();
}

export async function deleteListing(db: D1Database, id: string, editCodeHash: string, now: string): Promise<boolean> {
  const { meta } = await db
    .prepare(`DELETE FROM listings WHERE id = ? AND edit_code_hash = ? AND expires_at > ? AND ${NOT_EXAMPLE}`)
    .bind(id, editCodeHash, now)
    .run();
  return meta.changes > 0;
}

export async function renewListing(
  db: D1Database,
  id: string,
  editCodeHash: string,
  expiresAt: string,
  now: string,
): Promise<boolean> {
  const { meta } = await db
    .prepare(`UPDATE listings SET expires_at = ? WHERE id = ? AND edit_code_hash = ? AND expires_at > ? AND ${NOT_EXAMPLE}`)
    .bind(expiresAt, id, editCodeHash, now)
    .run();
  return meta.changes > 0;
}

export async function deleteExpired(db: D1Database, now: string): Promise<void> {
  await db.prepare(`DELETE FROM listings WHERE expires_at <= ? AND ${NOT_EXAMPLE}`).bind(now).run();
}
