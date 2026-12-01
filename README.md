# ProtectHerZone

> **Rehearsal / Demo Mode:** ProtectHerZone is a safety check-in rehearsal application. It notifies **only** the verified trusted contacts you explicitly invite and select, and **never** claims police or authority dispatch. For public emergency assistance in India, use the immediate **`Call 112`** action (available before sign-in and via the offline PWA shell).

## System Architecture

```mermaid
flowchart LR
  SPA["React + Vite + PWA Shell<br/>(offline-112.html, no API cache)"] -->|"Cookies + X-CSRF-Protection"| API["Express API (backend/index.js)<br/>Pino JSON logs (redacted)"]
  SPA -.->|"1-tap tel:112 (offline/signed-out)"| Dialer["Phone Dialler (112)"]
  API -->|"Replica Set Transactions<br/>(Incident + Delivery Outbox)"| Mongo[("MongoDB 8.0.15 (rs0)")]
  Worker["Standalone Delivery & Journey Worker<br/>(backend/src/worker/deliveryWorker.ts)"] -->|"Lease due deliveries & overdue journeys"| Mongo
  Worker -->|"Pluggable NotificationProvider"| SMTP["Sandbox SMTP Adapter<br/>(nodemailer)"]
  Worker -->|"Pluggable NotificationProvider"| SMS["Mock SMS India Provider"]
  SMS -->|"Signed Webhook (HMAC + 5m replay window)<br/>POST /api/v1/provider/events"| API
  SMTP & SMS -->|"Neutral link /ack/:token (no coordinates)"| Contact["Verified Contact"]
  Contact -->|"GET /ack/:token (read-only preview)<br/>POST /api/v1/recipient/ack (explicit click)"| API
  Contact -->|"X-Recipient-Token<br/>GET /api/v1/shares/:id (15m TTL)"| API
```

### Key Architectural Decisions (`docs/adr/`)
- [ADR 001: Consolidate Backend Runtime on Node.js and Express](docs/adr/001-express-consolidation.md)
- [ADR 002: MongoDB Transactional Outbox and Bounded Polling over Synchronous SMTP and Persistent WebSockets](docs/adr/002-transactional-outbox-over-websockets.md)
- [ADR 003: OWASP API Security Top 10 Mitigations](docs/adr/003-owasp-api-mitigations.md)

---

## Local Setup with Docker Compose

1. Copy the root environment template and generate five independent cryptographic keys:
   ```bash
   cp .env.example .env
   ```
   Generate each required secret (`ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET`, `DATA_ENCRYPTION_KEY`, `CONTACT_DIGEST_KEY`, `PROVIDER_WEBHOOK_SECRET`) independently:
   ```bash
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```
   Populate those values in `.env` (keep `CORS_ORIGINS=http://localhost:5173` and `APP_BASE_URL=http://localhost:5173` for local Vite development).

2. Start the MongoDB replica set (`rs0`), Express API (`:3001`), and standalone Delivery/Journey Worker:
   ```bash
   docker compose up --build --wait
   ```

3. Verify readiness (DB ping + outbox queue depth + journey counts):
   ```bash
   curl http://127.0.0.1:3001/health/ready
   ```

4. Start the frontend development server in a second terminal:
   ```bash
   cd frontend
   npm ci
   npm run dev
   ```
   Open `http://localhost:5173`.

---

## Running the Mock SMS Webhook Demo

1. Register and sign in via the web UI (`/signUp` → `/login`).
2. Add a trusted contact under `/familyDetails` using **Simulated India SMS** (`+91...`) and accept the single-use 24-hour invitation at `/invite/:token` (`POST /api/v1/contact-invitations/accept`).
3. On `/emergency`, preview the verified recipient list (optionally toggle the 15-minute expiring location share) and click **Send check-in alert** (`POST /api/v1/incidents` with `Idempotency-Key`, returning `202 Accepted` with `incidentId`).
4. The standalone worker (`backend/dist/worker/deliveryWorker.js`) leases the `Queued` delivery and dispatches it via `mock-sms-india`, transitioning the delivery state to `Sent`.
5. Simulate an authenticated carrier delivery callback against `POST /api/v1/provider/events`:
   ```bash
   node -e "
   const crypto = require('node:crypto');
   const secret = process.env.PROVIDER_WEBHOOK_SECRET;
   const ts = Math.floor(Date.now() / 1000);
   const payload = JSON.stringify({
     eventId: 'demo-evt-1',
     providerName: 'mock-sms-india',
     clientReference: '<DELIVERY_ID>',
     status: 'delivered',
     occurredAt: new Date().toISOString()
   });
   const sig = crypto.createHmac('sha256', secret).update(ts + '.' + payload).digest('hex');
   fetch('http://127.0.0.1:3001/api/v1/provider/events', {
     method: 'POST',
     headers: {
       'Content-Type': 'application/json',
       'X-Provider-Timestamp': String(ts),
       'X-Provider-Signature': sig
     },
     body: payload
   }).then(async r => console.log(r.status, await r.json()));
   "
   ```
6. Open `/ack/:token` and explicitly click **Confirm I saw this check-in** (`POST /api/v1/recipient/ack`) to transition the recipient status to `Acknowledged`. (`GET /ack/:token` is strictly read-only so link-preview crawlers cannot acknowledge alerts.)

---

## Security & Resilience Test Matrix

| Suite | Coverage |
|---|---|
| [backend/test/api.test.cjs](backend/test/api.test.cjs) | Fail-fast missing/identical token secrets; retired routes return `404`; CORS/CSRF enforcement; body size (`8kb`) & rate limits; email normalization & password floor; rotating hashed refresh cookies & reuse family revocation; cross-owner `Session` IDOR (`404`); 100 overlapping `/ready` requests. |
| [backend/test/sprint2.test.cjs](backend/test/sprint2.test.cjs) | Startup crypto key checks (`DATA_ENCRYPTION_KEY`, `CONTACT_DIGEST_KEY`, `PROVIDER_WEBHOOK_SECRET`); encrypted contact addresses + keyed HMAC digest uniqueness; 24h single-use invite expiry, replay refusal & block/opt-out; idempotent concurrent double-tap `POST /api/v1/incidents`; pending/removed contact & client-destination rejection; SMTP + mock SMS delivery without coordinates in previews; read-only `GET /ack/:token` vs `POST /api/v1/recipient/ack`; signed webhook replay bounds, deduplication & out-of-order updates; transient backoff, quarantine (`EXHAUSTED_RETRIES`), lease recovery & concurrent cancellation race; `ShareGrant` 15-minute read-time expiry, `Cache-Control: no-store`, zero coordinates (`0, 0`), latest-fix overwrite & post-revocation/forwarded-link denial. |
| [backend/test/sprint3.test.cjs](backend/test/sprint3.test.cjs) | `Journey` UTC `dueAt`/grace deadline lifecycle (`check-in`, `extend`, `cancel`, cross-owner IDOR); locked-tab/offline overdue journey single escalation via `escalationKey`; Pino JSON log redaction (auth headers, cookies, tokens, emails, coordinates); `/health/ready` live DB & outbox queue depth/oldest age reporting. |
| [frontend/test/safety.test.js](frontend/test/safety.test.js) | Text-only Leaflet station popups; zero-valued coordinates & geolocation watch/timer cleanup; zero embedded email addresses in `dist/`; PWA manifest, offline `112` fallback, and service worker exclusion of `/api/` and offline mutation replay. |

Run all suites locally:
```bash
cd backend && npm ci && npm run lint && npm run typecheck && npm test
cd ../frontend && npm ci && npm run lint && npm test
cd ../admin && npm ci && npm run lint && npm run build
```

---

## Measured Load-Test Results (`autocannon`)

Executed via `node backend/scripts/load-test.mjs` against a live Express API and `MongoMemoryReplSet` (`8.0.15`) at `100` concurrent connections:

| Endpoint | Connections | Requests | 2xx | Non-2xx / Errors / Timeouts | p50 (ms) | p95 (ms) | p99 (ms) | Mean RPS |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `GET /health/ready` | 100 | 500 | 500 | 0 / 0 / 0 | 529 | 701.79 | 814 | 166.67 |
| `POST /api/v1/incidents` (authenticated + transaction) | 100 | 200 | 200 | 0 / 0 / 0 | 806 | 1096.85 | 1185 | 100.00 |
