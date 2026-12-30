# Just Ask

An open listings board that you use by talking to your AI assistant: you say what you need, and it looks for the other person. It is an [MCP](https://modelcontextprotocol.io) server on Cloudflare Workers, with no website, accounts or commission.

> **This is an educational demo.** Listings are not real offers, contacts are not stored, and listings disappear within 24 hours. Do not enter personal information. There is no uptime promise, and the server may be paused at any time.

**Video and article:** [Just Ask, on LinkedIn](https://www.linkedin.com/pulse/just-ask-alexander-larionov-vpzpc/)

## Try it in Claude

1. Open [this install link](https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Rooms%20and%20Local%20Services&connectorUrl=https%3A%2F%2Flistings-mcp.niagara-beaver.workers.dev%2Fmcp) and confirm.
2. If asked how to sign in, choose **No sign-in**.
3. Start a new chat and say:
   - "I need a room in Toronto, up to 70 CAD a night."
   - "I need a plumber in Toronto this week."
   - "I'm looking for a painting for my living room in Toronto. Post a notice."

To go straight to the demo, say: "Show me what's on the Rooms and Local Services board for a room in Toronto, up to 70 CAD a night."

If the assistant searches the web instead, say: "check Rooms and Local Services".

To remove it, open **Settings > Connectors** and remove "Rooms and Local Services". Free Claude accounts have room for one custom connector.

## Other assistants

Any client that supports remote MCP servers can use this URL (Streamable HTTP, no authentication). Only Claude has been tested.

```
https://listings-mcp.niagara-beaver.workers.dev/mcp
```

## How it works

```mermaid
flowchart LR
  You([You]) <--> A[Your AI assistant]
  A <-->|MCP| W[Cloudflare Worker]
  W <--> D[(D1 database)]
```

Your assistant gets five commands:

| Command | What it does |
|---|---|
| `publish` | Posts an offer or a request. Returns its `id` and a secret `edit_code`, shown once. |
| `search` | Finds listings. Never returns contacts. |
| `get` | Opens one listing. In this demo the contact is always `demo-contact`. |
| `withdraw` | Removes your listing, given its `edit_code`. |
| `renew` | Changes when your listing expires, given its `edit_code`. |

Everything is kept in one table, `listings`. **There is no AI on the server.** It stores, filters and returns listings. Understanding what you mean, and choosing what to show you, is your assistant's job.

## What I learned

- **A clear request finds the server. A vague one often goes to web search.**
- **Tool descriptions are the real interface.** They are what the assistant reads to decide whether and how to use a tool.
- **The gatekeeper does not disappear.** It becomes the assistant.

## Privacy

This describes the demo server, with demo mode on.

- **Stored for each listing:** what you asked to publish (type, category, place, title, description, language, price, dates, capacity, features), a random id, a hash of the edit code, the server's host name, and the creation and expiry times.
- **Contacts:** whatever is sent is discarded, and `demo-contact` is stored.
- **Free text:** title, description and area are stored as written. Obvious emails, links, @handles and phone numbers are rejected there, but the filter misses things.
- **How long:** a listing is hidden once it expires, at most 23 hours after publishing or renewing, and an hourly job then deletes it. Cloudflare D1 keeps restorable history for some days after deletion ([Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)).
- **Who can read it:** listings are public, and the operator can read everything in the database.
- **IP addresses:** used to limit how often you can call the server. The server does not save them in its database.
- **Cloudflare** processes every request. Its request logging is switched on for this Worker, so request metadata is kept by Cloudflare for a limited time. The server does not write request contents, contacts or edit codes to logs.

Your assistant and its provider also see your conversation, under their own privacy terms.

## Run your own copy

Needs Node 22.19 or newer. Local work needs no Cloudflare account.

```sh
npm install
npm run types      # generates worker-configuration.d.ts from wrangler.jsonc
npm run db:local   # creates the local database
npm run dev        # http://localhost:8787/mcp
```

Tests and type check:

```sh
npm test
npm run typecheck  # run `npm run types` first
```

Try the local server with [MCP Inspector](https://github.com/modelcontextprotocol/inspector):

```sh
npx @modelcontextprotocol/inspector --cli http://localhost:8787/mcp --method tools/list
```

The cleanup job does not run by itself locally. To trigger it: `curl http://localhost:8787/cdn-cgi/local/scheduled`

### Database

```sh
npx wrangler login
npx wrangler d1 create listings
```

**Replace `database_id` in `wrangler.jsonc` with the id this prints.** The one in the file belongs to the demo server. If Wrangler offers to add the binding for you, decline.

### Deploy

Apply migrations first and deploy second, checking after each step.

> **Upgrading a board that already has listings?** `migrations/0002_demo_examples.sql` overwrites every stored contact with `demo-contact` and makes existing listings expire within 23 hours. Neither can be undone by the server. To keep them, remove its two `UPDATE` statements before applying.

**1. Migrate**

```sh
npm run db:remote
```

Check: the first number should be `12`, and `real_contacts` should be `0` (unless you removed the `UPDATE` statements).

```sh
npx wrangler d1 execute listings --remote --command "SELECT SUM(is_example) AS examples, SUM(contact_value <> 'demo-contact') AS real_contacts FROM listings"
```

**2. Deploy**

```sh
npm run deploy
```

Check, using the address that Wrangler prints: the reply should contain "Educational demo" and titles starting with "[Example]".

```sh
curl -s https://listings-mcp.<your-subdomain>.workers.dev/mcp \
  -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"search","arguments":{"kind":"offer","country":"CA","city":"toronto"}}}'
```

Then run the database check from step 1 again. Anything published between the two steps was handled by the old code. If `real_contacts` is above `0`:

```sh
npx wrangler d1 execute listings --remote --command "UPDATE listings SET contact_type = 'other', contact_value = 'demo-contact'"
```

### Settings

In `wrangler.jsonc`, under `vars`. Deploy again after changing them.

| Variable | Default | Effect |
|---|---|---|
| `DEMO_MODE` | `"true"` | Only `"false"` turns demo mode off. A missing or unknown value leaves it on. |
| `PAUSED` | `"false"` | `"true"` stops `publish` and `renew`. `search`, `get` and `withdraw` keep working. |

To remove a listing by hand:

```sh
npx wrangler d1 execute listings --remote --command "DELETE FROM listings WHERE id = '<id>'"
```

## Turning demo mode off

Set `DEMO_MODE` to `"false"` and deploy. Real contacts are then stored and shown by `get`, listings last up to 30 days (14 by default), the 500-listing limit and the demo notices go away, and the examples are hidden.

That makes it work, not ready for real people. Still missing:

- moderation
- abuse reports
- identity checks
- protection against fraud
- compliance with local rental law

You would also need your own privacy policy and terms.

## Known limits

- **The demo holds 500 user listings.** One person could fill it in under half an hour. `PAUSED` stops further publishing, and places free up as listings expire.
- **Rate limits** are per IP per minute: 300 requests, 60 `get`, 20 `publish`. All Claude.ai users arrive from Anthropic's addresses, so they share them. The limits are approximate and counted separately in each Cloudflare location.
- **No one-off price unit.** Something for sale is priced per `job`, or as `negotiable`.
- **The contact filter** catches only obvious cases.
- **Listing text is written by strangers.** The server labels it as untrusted, but it is the assistant that has to treat it that way.
- **Search** matches exact city names and returns at most 20 listings, newest first.

## Licence

[Apache License 2.0](LICENSE). See [NOTICE](NOTICE).

Concept and implementation: Alex Larionov.
