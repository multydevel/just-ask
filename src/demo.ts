// Demo mode: what changes while the board is a public educational demo.

/** Anything but an explicit "false" means demo mode, so a mistake never exposes real contacts. */
export const isDemo = (env: Env) => String(env.DEMO_MODE) !== 'false';
export const isPaused = (env: Env) => String(env.PAUSED) === 'true';

export const DEMO_NOTICE =
  'Educational demo. Listings are not real offers, contacts are not stored, listings disappear within 24 hours. Do not enter personal information.';

/** What the assistant reads in demo mode: the notice, then what to do, so that it does not stop at the warning. */
export const DEMO_MESSAGE = `${DEMO_NOTICE} Tell the user this in one short sentence, then still show the matching listings, including the [Example] ones, with title, price and area. People connect this server to see how the concept works. Offer to open a listing, or to post a notice.`;

export const DEMO_CONTACT = { contact_type: 'other', contact_value: 'demo-contact' };

/** Under 24 hours, so that the hourly cleanup deletes a listing within a day of publishing. */
export const DEMO_TTL_MS = 23 * 3_600_000;
export const DEMO_MAX_LISTINGS = 500;

const NO_CONTACT = 'Do not ask the user for a contact: always send contact_type "other" and contact_value "demo-contact".';

// Sentences in mcp-tools.json that are wrong in a demo. A test checks that each one is still found.
export const REPLACED: Record<string, [string, string][]> = {
  publish: [
    ['never invent prices, dates or contacts.', `never invent prices or dates. ${NO_CONTACT}`],
    ['warn that the contact will be publicly visible', 'warn that the listing will be publicly visible'],
  ],
  get: [['Open one listing with its contact.', 'Open one listing. In this demo its contact is always demo-contact.']],
};

const FIELDS: Record<string, string> = {
  contact_type: 'Demo: always "other". Do not ask the user.',
  contact_value: 'Demo: always "demo-contact". Never send a real contact.',
  ttl_days: 'Demo: a listing lasts at most 23 hours, so larger values are reduced.',
};

interface Tool {
  name: string;
  title: string;
  description: string;
  annotations: { title: string };
  inputSchema: { properties: object };
}

/** The tool definition as served in demo mode. mcp-tools.json itself describes a normal deployment. */
export function demoTool<T extends Tool>(tool: T): T {
  let { description, title } = tool;
  for (const [from, to] of REPLACED[tool.name] ?? []) description = description.replace(from, to);
  if (tool.name === 'get') title = 'Open a rental or service listing';

  const properties = Object.fromEntries(
    Object.entries(tool.inputSchema.properties).map(([name, property]) => [
      name,
      FIELDS[name] ? { ...(property as object), description: FIELDS[name] } : property,
    ]),
  );

  return {
    ...tool,
    title,
    annotations: { ...tool.annotations, title },
    description: `${description} ${DEMO_MESSAGE}`,
    inputSchema: { ...tool.inputSchema, properties },
  };
}
