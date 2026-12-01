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

Use one Express application in `backend/index.js` and one MongoDB startup path. Node and Docker use the standard HTTP listener and run the standalone delivery worker in `backend/src/worker/deliveryWorker.ts`. Domain modules are compiled from strict TypeScript into `backend/dist/`.

The Cloudflare target uses the official `cloudflare:node` `handleAsNodeRequest` adapter to invoke the same Express handlers. The public Worker forwards requests to a Durable Object, which can retain its MongoDB pool across invocations. This avoids cross-request socket reuse in a plain Worker. The minute Cron Trigger calls the same delivery and overdue-journey methods through an internal Durable Object RPC. [Cloudflare Node HTTP adapter](https://developers.cloudflare.com/workers/runtime-apis/nodejs/http/) · [Cloudflare MongoDB integration](https://developers.cloudflare.com/workers/databases/third-party-integrations/mongodb/)

## Consequences

- **Positive**: Eliminates connection teardown races under overlapping traffic, guarantees single CORS/CSRF/header policy enforcement, enables MongoDB multi-document transactions and replica-set pooling, and runs cleanly under Docker Compose (`mongo:8.0.15` replica set `rs0` + `api` + `worker`).
- **Trade-off**: The Cloudflare target adds a Durable Object hop and runs batches on a one-minute schedule. Verify cold-start latency, queue age and network access to MongoDB and any sandbox SMTP provider before routing traffic. Node and Docker use a continuous worker loop. Deployment steps are in [Cloudflare deployment](../../backend/CLOUDFLARE_DEPLOY.md).
