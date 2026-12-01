# ADR 002: MongoDB Transactional Outbox and Bounded Polling over Synchronous SMTP and Persistent WebSockets

- **Status**: Accepted
- **Date**: 2026-12-01
- **Context**: `docs/PROJECT_TRANSFORMATION_PLAN.md`, `docs/TECHNICAL_AUDIT.md`

## Context

In the original codebase, emergency actions either faked success (`Emergency.jsx`) or attempted unpooled synchronous Gmail SMTP (`sendEmail.js`) directly inside the HTTP request path. Synchronous sending caused two severe safety defects:
1. **Interactive wait budget & false success**: A slow or failing SMTP handshake blocked the user's request or masked individual recipient failures behind a single HTTP status.
2. **No delivery durability or partial-failure recovery**: Double-tapping could trigger duplicate sends, partial failures could not be retried independently per recipient, and there was no durable record of `Queued`, `Sent`, `Delivered`, `Acknowledged`, `Failed`, or `Cancelled` states.

At the same time, introducing persistent bidirectional WebSockets for real-time status delivery adds sticky-session, heartbeat, and reconnection complexity on constrained Indian mobile networks with minimal MVP benefit.

## Decision

1. **MongoDB Transactional Outbox**: `POST /api/v1/incidents` validates an `Idempotency-Key` header (`unique { ownerId, idempotencyKey }`), pulls only verified owner contacts, and atomically commits both the `Incident` and per-recipient `Delivery` records (`kind: 'alert'`, `state: 'Queued'`) inside a MongoDB replica-set transaction before returning `202 Accepted`.
2. **Leased Standalone Worker**: `backend/src/worker/deliveryWorker.ts` leases due deliveries (`state + nextAttemptAt + leaseExpiresAt`), dispatches via a pluggable `NotificationProvider` interface (`smtp-email` via `nodemailer` and `mock-sms-india`), retries transient failures with bounded exponential backoff, quarantines exhausted jobs (`quarantinedAt`), reconciles concurrent cancellations, and escalates overdue `Journey` deadlines once via `escalationKey`.
3. **Bounded Client Polling**: `frontend/src/Components/EmergencyButton/Emergency.jsx` polls `GET /api/v1/incidents/:id` every 3 seconds with `AbortController`, stopping automatically once all recipients settle or after 60 cycles (3 minutes), with accessible `aria-live="polite"` updates and a manual refresh control.

## Consequences

- **Positive**: Request latency for `POST /api/v1/incidents` is decoupled from external SMTP/SMS latency; idempotent double-taps create strictly one incident; per-recipient delivery and cancellation state is durable across worker restarts; and mobile clients tolerate intermittent connectivity without holding open sockets.
- **Trade-off**: Requires a MongoDB replica set (`rs0` in `docker-compose.yml`, `MongoMemoryReplSet` in tests) for multi-document transactions and adds up to ~3 seconds of status UI lag compared to push sockets. Server-Sent Events (SSE) can replace bounded polling later without altering the outbox schema.
