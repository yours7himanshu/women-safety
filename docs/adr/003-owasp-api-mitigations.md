# ADR 003: OWASP API Security Top 10 Mitigations

- **Status**: Accepted
- **Date**: 2026-12-01
- **Context**: `docs/SECURITY_AUDIT.md`, `AGENTS.md`

## Context

`docs/SECURITY_AUDIT.md` mapped vulnerabilities in the initial prototype to the OWASP API Security Top 10 (2023), highlighting hardcoded recipient lists, `localStorage` JWT leaks, fallback signing secrets, unauthenticated mail relay, missing ownership boundaries, and raw error/coordinate disclosure.

## Decision & Concrete Mitigations

| OWASP Risk | Mitigation Implemented |
|---|---|
| **API1: Broken Object Level Authorization** | Resource ownership is derived exclusively from the server-verified session (`req.identity.sub` in `backend/src/security/authMiddleware.ts`). Every read/write on `Session`, `Contact`, `Incident`, `Journey`, and owner `ShareGrant` queries `{ _id, ownerId }`, returning `404` on cross-owner access. Recipient `ShareGrant` reads require a matching `X-Recipient-Token` or `Bearer` token verified against SHA-256 token hashes and active `verified` contact status. |
| **API2: Broken Authentication** | Startup fails fast if `ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET`, `DATA_ENCRYPTION_KEY`, `CONTACT_DIGEST_KEY`, or `PROVIDER_WEBHOOK_SECRET` are missing, too short, or identical (`tokenGenerator.js`, `crypto.ts`). Sessions use `HttpOnly; SameSite=Lax; Secure` cookies, rotating refresh token hashes (`Session` in `session.ts`) with reuse detection revoking the entire family, and strict `Origin` + `X-CSRF-Protection: 1` checks on cookie-authenticated writes. `localStorage` stores zero tokens. |
| **API4: Unrestricted Resource Consumption** | Express enforces an `8kb` JSON body cap, `express-rate-limit` throttles auth mutations (`15 / 15m`), contacts/incidents/journeys (`60 / 15m` per user/IP via `ipKeyGenerator`), and share updates (`300 / 15m`). Per-owner contact count is capped at `20`. Geolocation watches are explicitly bounded/cleared, and client status polling is capped at 60 cycles. |
| **API6: Unrestricted Access to Sensitive Business Flows** | Generic `/send-email` and `/patient` endpoints are retired (`404`). `POST /api/v1/incidents` requires `Idempotency-Key`, rejects client-supplied destination addresses, and selects only `verified` contacts whose single-use 24h invitation was explicitly accepted. `GET /ack/:token` is strictly read-only so link-preview crawlers cannot acknowledge alerts (`POST /api/v1/recipient/ack` required). Contact opt-out/block immediately revokes active shares and blocks future invites. `ShareGrant` enforces 15-minute expiry and `revokedAt` on every read with `Cache-Control: no-store`. |
| **API8: Security Misconfiguration** | Helmet security headers, `Permissions-Policy: geolocation=(self)`, `Referrer-Policy: no-referrer` on token/share views, strict CORS origin allowlist, `strict: 'throw'` on Mongoose schemas, and Pino structured JSON logging (`backend/src/observability/logger.ts`) redacting auth headers, cookies, tokens, emails, query strings, and coordinates. |
| **API10: Unsafe Consumption of APIs** | Outbound provider dispatch uses an explicit `NotificationProvider` interface with transport timeouts (`5s`/`10s` on SMTP) and strict transient vs permanent error classification. Incoming `POST /api/v1/provider/events` webhooks enforce HMAC-SHA256 signature verification over raw request bytes (`timingSafeEqual`), 5-minute replay bounds (`X-Provider-Timestamp`), unique `{ providerName, eventId }` deduplication, and monotonic out-of-order state transitions. Background reverse geocoding is excluded from the emergency path. |

## Consequences

- **Positive**: Enforces defense-in-depth across object ownership, session lifecycle, provider trust boundaries, and privacy minimization, verified by automated negative-path and integration tests (`api.test.cjs`, `sprint2.test.cjs`, `sprint3.test.cjs`).
- **Trade-off**: Strict `Origin` + `X-CSRF-Protection` checks and mandatory cryptographic keys require explicit configuration in `.env` and same-site/allowlisted deployments.
