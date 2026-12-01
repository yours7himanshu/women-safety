# ADR 001: Consolidate Backend Runtime on Node.js and Express

- **Status**: Accepted
- **Date**: 2026-12-01
- **Context**: `docs/TECHNICAL_AUDIT.md`, `docs/SECURITY_AUDIT.md`, `AGENTS.md`

## Context

The repository originally maintained two divergent HTTP entrypoints sharing Mongoose models and controllers:
1. A Cloudflare Worker adapter (`backend/worker.js` and `backend/mongoose-edge.cjs`), and
2. A Node.js Express server (`backend/index.js`).

Static and runtime analysis in `docs/TECHNICAL_AUDIT.md` identified several operational and correctness risks caused by maintaining both runtimes:
- **Connection lifecycle races**: `worker.js` connected Mongoose (`maxPoolSize: 1`) before validation and tore down the shared connection in a `finally` block per request, causing overlapping requests to disconnect in-flight peers.
- **Synchronous completion hang**: The Hono adapter resolved its completion promise on `next()` or async handler completion, causing synchronous terminal handlers to hang.
- **Divergent security behavior**: Worker CORS reflected request origins with credentials while Express allowed different preflight methods; readiness checks (`/health`) reported process liveness rather than database connectivity; and `mongoose-edge.cjs` depended on an unmaintained internal Mongoose entrypoint.
- **Background execution requirements**: Durable outbox leasing, SMTP pooling (`nodemailer`), and server-enforced overdue journey escalation require a long-lived worker loop alongside a persistent MongoDB replica set pool.

## Decision

Retire the Hono Cloudflare Worker adapter (`backend/worker.js` and `backend/mongoose-edge.cjs`) and standardize on a single canonical Node.js + Express + MongoDB runtime (`backend/index.js`) paired with a standalone Node worker process (`backend/src/worker/deliveryWorker.ts`) backed by a persistent connection pool (`backend/src/db/db.js`, `maxPoolSize: 10`). All new domain modules (`sessions`, `contacts`, `incidents`, `outbox`, `shares`, `journeys`, `observability`, `security`) are written in strict TypeScript compiling to `backend/dist/`.

## Consequences

- **Positive**: Eliminates connection teardown races under overlapping traffic, guarantees single CORS/CSRF/header policy enforcement, enables MongoDB multi-document transactions and replica-set pooling, and runs cleanly under Docker Compose (`mongo:8.0.15` replica set `rs0` + `api` + `worker`).
- **Trade-off**: Requires stateful container or VM hosting near the MongoDB replica set instead of serverless edge isolates; mitigated by keeping the Express API stateless with DB-backed sessions and horizontal worker leasing.
