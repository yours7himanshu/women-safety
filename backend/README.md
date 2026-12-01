# Express API

Use Node 22 and npm 10 or newer. From system Node, generate each signing secret independently with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Paste the generated values into the ignored local environment file.

For local Compose development, copy the root `.env.example` to `.env`, set both keys and run `docker compose up --build --wait` from the repository root. The API binds to host loopback port 3001. The replica set is reachable by containers on the Compose network. This Compose stack is for local development.

For standalone development, copy `backend/.env.example` to `backend/.env` and point `MONGO_URI` at your own replica set. Run `npm ci`, `npm run build` and `npm start` from `backend`. From `frontend`, run `npm ci` and `npm run dev`. Use `http://localhost:5173` to match the sample allowlist. `/health` reports process liveness and `/ready` checks the database.

For staging, set `NODE_ENV=production`, serve over HTTPS and configure exact frontend origins in `CORS_ORIGINS`. Use a same-origin proxy or same-site frontend and API hosts with `VITE_API_BASE` pointing to the API. Secure SameSite=Lax cookies require a compatible browser site relationship. All auth mutations require the allowed browser Origin and the frontend's `X-CSRF-Protection: 1` header. Keep `TRUST_PROXY_HOPS` at 0 for direct traffic. Set the exact trusted proxy hop count only when direct API traffic is prevented. Auth rate limits are per process. Set a shared limit or gateway policy before adding API replicas.

Check imported users for non-normalized or duplicate emails before cutover. Startup waits for MongoDB and required indexes. Existing Worker deployments need a separate host and routing cutover. Old login tokens require users to sign in again.

Run `npm run lint`, `npm run typecheck`, `npm run build` and `npm test` from `backend`. Tests use a disposable MongoDB 8.0.15 replica set and random per-run signing keys. Use `MONGOMS_SYSTEM_BINARY` to point to a local MongoDB 8.0.15 executable when the test system cannot download it.
