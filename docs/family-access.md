# Family access: keeping Pulse Desk private, and using it from Claude

Pulse Desk is private. Only people on the family list can open the site or connect it to Claude. Each person has
their own access code. Nothing on the site or in Claude can trade, order or change anything; it only reads.

## 1. Setting it up (the owner, once)

1. On your own computer, in the project folder, make the codes:

   ```
   node scripts/make-family-codes.mjs dad mum gran
   ```

   This writes everything to `~/.config/pulse-desk/family-access.txt` (only you can read it) and prints nothing
   secret. The file holds two settings, `FAMILY_ACCESS` and `AUTH_SECRET`, and each person's code.

2. In Vercel: open the project → **Settings** → **Environment Variables**. Add, for **Production**:
   - `FAMILY_ACCESS`: the whole `FAMILY_ACCESS=` line's value from the file (it looks like
     `dad:abcd-efgh-…,mum:wxyz-…`).
   - `AUTH_SECRET`: the `AUTH_SECRET=` line's value. This is the key that signs everyone's sign-in. Never share it.
   - Optional: `PUBLIC_ORIGIN` = `https://pulse-desk-kappa-two.vercel.app`, so sign-in links always name the main
     address.

3. **Redeploy** (Deployments → the latest → Redeploy). Vercel only picks up changed settings on a new deployment.

4. Give each person their own code privately (in person or a private message). Codes are 20 letters and digits in
   groups of four; capitals, spaces and dashes don't matter when typing.

Until both settings are there, the site is public (anyone with the address can open it; search engines are still asked
not to list it) and the Claude connection cannot sign anyone in. Setting both and redeploying turns the lock on. The
scheduled data jobs keep working either way.

## 2. Adding or removing a person

- **Add someone:** `node scripts/make-family-codes.mjs nan`. This keeps everyone else's code and the key, and adds a
  code for nan. Copy the new `FAMILY_ACCESS` value into Vercel and redeploy.
- **Remove someone:** in Vercel, edit `FAMILY_ACCESS` and delete their `name:code` entry, then redeploy. From the next
  request after the redeploy they are signed out of the site **and** their Claude connection stops working.
- **Give someone a new code** (say they shared it): delete their line from the file, run the script again with their
  name, update `FAMILY_ACCESS` in Vercel and redeploy. Their old code, cookie and Claude connection all stop working.
- **Sign everyone out at once:** `node scripts/make-family-codes.mjs --new dad mum gran` makes new codes for everyone
  and a new key. Update both settings in Vercel and redeploy.

After 10 wrong codes from one place within 15 minutes, that place has to wait 15 minutes.

## 3. Using the website

Open https://pulse-desk-kappa-two.vercel.app, type your code, and you stay signed in on that device for 30 days. The
bottom-left corner says who is signed in and has a "Sign out" button.

## 4. Connecting Pulse Desk to Claude

Pulse Desk can be added to Claude as a read-only "connector". Claude can then look things up on Pulse Desk for you
(stock details, the Under $10 lists, prediction markets, weather, test results and so on). Check that your Claude
plan allows custom connectors.

### Claude on the web, the desktop app and the phone apps

1. Go to claude.ai → **Settings** → **Connectors** → **Add custom connector**.
2. Name: `Pulse Desk`. URL: `https://pulse-desk-kappa-two.vercel.app/api/mcp`. Leave any advanced settings empty.
3. Click **Connect**. A Pulse Desk page opens asking for your access code. Type it and choose
   **Allow read-only access**.
4. That's it. The connector shows up in the Claude desktop app and the Claude phone apps too, because they use the
   same account. In a chat you can switch it on or off from the tools menu.

### Claude Code

```
claude mcp add --transport http pulse-desk https://pulse-desk-kappa-two.vercel.app/api/mcp
```

Then start Claude Code, type `/mcp`, choose `pulse-desk` and sign in: a browser page opens asking for your access
code.

### What Claude will and won't do with it

- Every tool only reads. None of them can buy, sell, bet, size a position or change anything.
- Nothing from Pulse Desk is advice. The connector tells Claude to pass on each test's verdict ("passed",
  "did not pass", "too few to tell", "not yet run", "being tested, not used in any score") along with the figures.
- A dash (–) means there is no figure.

## 5. How it works (for whoever maintains the site)

- `server/middleware/family-gate.ts` runs in front of everything the deployed site answers and calls
  `src/lib/family/gate.server.ts`. Pages without a valid cookie go to `/login`; server functions (`/_serverFn/…`) and
  `/api/…` get 401. Every response carries `X-Robots-Tag: noindex, nofollow`, and `/robots.txt` disallows everything.
- The cookie (`__Host-pulse_family`, HttpOnly, Secure, SameSite=Lax, 30 days) holds the name, the sign-in time and a
  keyed fingerprint of the person's code, signed with `AUTH_SECRET`. It is checked against `FAMILY_ACCESS` on every
  request, so removing a person or changing their code takes effect at once.
- The Claude connector uses OAuth (`src/lib/family/oauth.server.ts`): `/.well-known/oauth-protected-resource`,
  `/.well-known/oauth-authorization-server`, `/oauth/register`, `/oauth/authorize` (the code form), `/oauth/token`.
  PKCE (S256) is required. Only Claude's own callback addresses (https://claude.ai, https://claude.com) and
  http://localhost / http://127.0.0.1 can register. Access tokens last 1 hour, refresh tokens 30 days, and each
  refresh replaces both; a refresh token used twice ends that connection. The database (migration
  `0021_family_connections.sql`) stores only SHA-256 hashes of codes and tokens.
- The MCP server is `src/routes/api/mcp.ts` → `src/lib/family/mcp.server.ts`, with the tools in
  `src/lib/family/mcp-tools.server.ts`. Each tool calls the same loader its tab on the site uses.

Routes that skip the cookie, and why:

| Path | Why |
| --- | --- |
| `/login`, `/logout`, `/family/whoami` | The sign-in itself. |
| `/robots.txt`, `/assets/…`, `/favicon.svg`, `/__grok/…`, `/sw.js` | Static files; no data (`/sw.js` is the service worker, nextlevel 2026-12-14). |
| `/.well-known/oauth-…`, `/oauth/register`, `/oauth/authorize`, `/oauth/token` | The connector's sign-in; the form asks for an access code. |
| `/api/mcp` | Checks its own OAuth token on every call. |
| `/api/alerts-feed` | A person's private alerts feed: checks its own `?k=` token (only its SHA-256 is kept; a new one revokes the old; a person taken off the list loses it). Wrong tokens count toward the sign-in lockout. |
| `/api/collect`, `/api/jobs`, `/api/health/daily` | Check `CRON_SECRET` themselves (Vercel cron, GitHub jobs). |
| `/api/tick` | The cron-job.org pinger. It only nudges the collector when it is due and answers ran/ok. |
| `/api/health`, `/api/sources` | GitHub jobs read these yes/no answers without a secret. Their `?detail=1` view needs a cookie or the `CRON_SECRET` bearer. |

For local development without the lock, set `PULSE_AUTH_DISABLED=1` (ignored in production). The lock runs in the
built server (`npm run build`, `npm run preview`, Vercel); the plain `npm run dev` server does not run it.
