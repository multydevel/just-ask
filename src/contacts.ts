// Catches obvious contacts in public text, which `search` returns to everyone.
// Deliberately conservative: a missed contact is better than rejecting a date or a price.

const START = String.raw`(?<!\d)(?<!\d[.,])`; // not in the middle of a longer number
const END = String.raw`(?!\d)`;
const GAP = String.raw`[\s.\-–]?`;

const PHONES = [
  // International: +7 916 123-45-67, +1 (416) 555-0199
  String.raw`\+(?:[\s.\-–()]{0,2}\d){8,15}`,
  // North America: 416-555-0199, (416) 555 0199
  String.raw`${START}\(?\d{3}\)?${GAP}\d{3}[.\-–\s]\d{4}${END}`,
  // Russia and Kazakhstan: 8 (916) 123-45-67
  String.raw`${START}[78]${GAP}\(?\d{3}\)?${GAP}\d{3}${GAP}\d{2}${GAP}\d{2}${END}`,
  // Ukraine and much of Europe: (067) 123-45-67
  String.raw`${START}\(?0\d{2}\)?${GAP}\d{3}${GAP}\d{2}${GAP}\d{2}${END}`,
  // Local: 555-12-34
  String.raw`(?<![\d.,\-])\d{3}-\d{2}-\d{2}(?![\d\-])`,
  // Unformatted: 4165550199
  String.raw`${START}\d{10,15}${END}`,
].map((source) => new RegExp(source));

const PATTERNS: [string, RegExp[]][] = [
  ['an email address', [/[^\s@]+@[^\s@]+\.\p{L}{2,}/u]],
  ['a link', [/https?:\/\/|www\./i, /(?<![\p{L}\p{N}])[a-z0-9-]+\.(?:com|net|org|info|biz|io|me|ca|ru|ua|by|kz)(?![\p{L}\p{N}])/iu]],
  ['an @handle', [/(?<![\p{L}\p{N}_])@[a-z][a-z0-9_]{2,}/iu]],
  ['a phone number', PHONES],
];

/** Returns what kind of contact the text seems to contain, or null. */
export function findContact(text: string): string | null {
  return PATTERNS.find(([, patterns]) => patterns.some((p) => p.test(text)))?.[0] ?? null;
}
