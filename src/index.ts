import { createMcpHandler } from '@modelcontextprotocol/server';
import { deleteExpired } from './db';
import { createServer } from './tools';

const MAX_BODY_BYTES = 16 * 1024; // the largest valid publish call is a few KB

const error = (status: number, message: string, headers?: HeadersInit) =>
  Response.json({ jsonrpc: '2.0', id: null, error: { code: -32000, message } }, { status, headers });

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== '/mcp') return new Response('Not found. The MCP endpoint is /mcp.', { status: 404 });

    const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
    if (!(await env.REQUEST_LIMIT.limit({ key: ip })).success) {
      return error(429, 'Rate limit reached. Wait one minute, then try again.', { 'retry-after': '60' });
    }

    if (request.method === 'POST') {
      const body = await request.clone().arrayBuffer();
      if (body.byteLength > MAX_BODY_BYTES) return error(413, 'Request body is too large.');
      // A batch would let one request make many calls and slip past the limit above.
      if (new TextDecoder().decode(body).trimStart().startsWith('[')) {
        return error(400, 'JSON-RPC batches are not supported. Send one message per request.');
      }
    }

    return createMcpHandler(() => createServer({ env, ip, origin: url.host })).fetch(request);
  },

  async scheduled(_controller, env): Promise<void> {
    await deleteExpired(env.DB, new Date().toISOString());
  },
} satisfies ExportedHandler<Env>;
