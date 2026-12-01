# Cloudflare Workers deployment

Run the commands below from `backend/` using a Wrangler-supported Node.js release. Use the project’s locked dependencies.

```sh
npm ci
npx wrangler deploy --dry-run
```

Wrangler compiles TypeScript and builds `dist/cloudflare/cloudflareEntry.mjs` with Node package resolution before upload. The compatibility date `2026-12-01` enables native Node.js compatibility and v2 defaults. The HTTP adapter is `handleAsNodeRequest` from `cloudflare:node`. The same Express application still starts from `index.js` under Node or Docker. [Cloudflare Node HTTP documentation](https://developers.cloudflare.com/workers/runtime-apis/nodejs/http/) · [Node compatibility defaults](https://developers.cloudflare.com/changelog/post/2026-08-04-nodejs-compat-default/)

## Configure the Worker

Use a reachable TLS-enabled MongoDB replica set with transactions and an index-capable application account. Keep the frontend and API same-site over HTTPS for secure cookie sessions. Set `CORS_ORIGINS` to a comma-separated list of exact frontend origins and `APP_BASE_URL` to the public origin that serves the recipient links, with no trailing slash. Use separate strong access and refresh token secrets, and distinct cryptographic keys as configured in the existing Express deployment. [Cloudflare MongoDB integration](https://developers.cloudflare.com/workers/databases/third-party-integrations/mongodb/)

Authenticate Wrangler against the intended Cloudflare account, then enter each value at its prompt. Preserve the encryption and contact digest keys if reusing an existing database.

```sh
npx wrangler login
npx wrangler secret put MONGO_URI
npx wrangler secret put CORS_ORIGINS
npx wrangler secret put APP_BASE_URL
npx wrangler secret put ACCESS_TOKEN_SECRET
npx wrangler secret put REFRESH_TOKEN_SECRET
npx wrangler secret put DATA_ENCRYPTION_KEY
npx wrangler secret put CONTACT_DIGEST_KEY
npx wrangler secret put PROVIDER_WEBHOOK_SECRET
```

Optional email delivery uses the existing `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`, `SMTP_SECURE`, `SMTP_USER` and `SMTP_PASS` configuration. Set these through Worker secrets for staging with a sandbox mail server on a supported port such as 465 or 587. Workers block outbound SMTP port 25 by default. [Cloudflare TCP socket limits](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/#considerations)

For the ProtectHerZone Vercel project, set the production build variable `VITE_API_BASE` to `/` and redeploy the frontend. Its `/api/*` rewrite forwards requests to the Worker under the frontend origin so the browser can send the existing `SameSite=Lax` session cookies. Keep the frontend origin in the Worker's `CORS_ORIGINS`.

## Local development and release

Create an ignored `backend/.dev.vars` with synthetic rehearsal values matching the required settings, using a disposable MongoDB replica set. Start Wrangler and trigger a test cycle from a second terminal.

```sh
npm run cf:dev
curl "http://localhost:8787/cdn-cgi/local/scheduled?format=json"
```

If Wrangler on Windows reports a local SQLite path error, pass a short persistence path with `npm run cf:dev -- --persist-to <short-path>`. [Workerd Windows path-length issue](https://github.com/cloudflare/workerd/issues/8930)

The public Worker forwards HTTP requests and schedules an internal RPC on a single Durable Object. A warm object reuses Mongoose’s pool across REST requests and cron cycles. Warm instances can be evicted and reinitialize. The first invocation verifies MongoDB and creates the same indexes as the Node entrypoint. The scheduled RPC runs one bounded overdue-journey batch followed by one delivery batch each minute. The Docker worker retains its faster standalone loop. Check oldest queue age and confirm whether one-minute scheduling fits the staging alert expectations. [Cloudflare Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/)

When authorized for the target account, run `npm run deploy` or `npx wrangler deploy`. The first deploy applies the Durable Object migration. In staging, verify `/health/ready`, allowed-origin login with secure cookies, a cited assistant response and a synthetic overdue journey that reaches the outbox. Set your frontend API origin and Cloudflare route before any traffic cutover.
