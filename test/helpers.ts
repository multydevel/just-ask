import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { env, exports } from 'cloudflare:workers';
import worker from '../src/index';

export const URL_MCP = 'https://listings.test/mcp';

let nextIp = 0;

/** A real MCP client wired to the Worker. Each one has its own IP, so rate limits do not overlap. */
export async function connect(options: ConstructorParameters<typeof Client>[1] = {}, vars?: Record<string, string | undefined>) {
  const ip = `10.0.${Math.floor(nextIp / 250)}.${nextIp++ % 250}`;
  const client = new Client({ name: 'test', version: '1.0.0' }, options);
  const transport = new StreamableHTTPClientTransport(new URL(URL_MCP), {
    fetch: (input, init) => {
      const request = new Request(input, init);
      request.headers.set('cf-connecting-ip', ip);
      // `vars` replaces variables for this client only.
      return vars ? worker.fetch(request as Request<unknown, IncomingRequestCfProperties>, { ...env, ...vars } as Env) : exports.default.fetch(request);
    },
  });
  await client.connect(transport);

  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args });
    const text = (result.content as { text: string }[])[0]!.text;
    return { isError: result.isError === true, text, data: result.structuredContent as any };
  };
  return { client, call };
}

export const room = {
  kind: 'offer',
  category: 'room',
  country: 'CA',
  city: 'toronto',
  title: 'Furnished room near Ossington station',
  price_amount: 900,
  currency: 'CAD',
  price_unit: 'month',
  date_from: '2099-05-01',
  date_to: '2099-05-31',
  contact_type: 'telegram',
  contact_value: '@anna_rooms',
};

/** Built from parts, so that no file holds an email address. */
export const email = (name: string, domain = 'example.com') => [name, domain].join('@');

export const find = { kind: 'offer', country: 'CA', city: 'toronto' };
