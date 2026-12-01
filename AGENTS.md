# AGENTS.md — ProtectHerZone

## Source of truth
Read `docs/PROJECT_TRANSFORMATION_PLAN.md`, `docs/SECURITY_AUDIT.md`, and `docs/TECHNICAL_AUDIT.md` before planning edits. Treat them as the authoritative specification.

## Architecture invariants
- Canonical backend: Express + MongoDB, with one application and a shared database startup path. Node and Docker run `backend/index.js`. Cloudflare Workers use the official `cloudflare:node` adapter in `backend/src/cloudflareEntry.ts` with a Durable Object for pool reuse. Use the official `wrangler` CLI. See [Cloudflare deployment](backend/CLOUDFLARE_DEPLOY.md).
- Write all new backend domain modules (`sessions`, `contacts`, `incidents`, `outbox`, `shares`, `journeys`) in TypeScript with strict schema validation.
- Keep React + Vite + Tailwind on the frontend. Add a single shared API client module; do not mix ad-hoc `fetch` and `axios` calls.
- Never claim police/authority dispatch or live response. Always keep a 1-tap `112` dial action reachable before login. Keep a visible "Rehearsal / Demo Mode" banner.
- Simulate Indian SMS via a pluggable `NotificationProvider` interface (real SMTP/email adapter + signed mock SMS webhook simulator). Do not integrate paid DLT SMS gateways.

## Security & privacy rules (non-negotiable)
- Never commit secrets, fallback JWT signing keys, or hardcoded recipient email addresses. Fail fast on startup if required env vars are missing.
- Never store auth tokens in `localStorage` or log credentials, emails, or GPS coordinates.
- Derive resource ownership strictly from the authenticated server session; enforce owner checks on every read/write.
- Never weaken validation, auth checks, or assertions to make a failing test pass.

## Git & verification workflow
- Work only on the branch named in the active sprint prompt. Never push directly to `main`.
- Make small, logical commits per sub-task.
- Before finishing any sprint, run clean install, lint, typecheck, build, and all unit/integration tests.
- Stop and report if a required local service (e.g., MongoDB replica set) is unavailable or if more than 5 tests fail repeatedly.

## Required final report format
End every sprint run with:
1. `BRANCH & COMMITS`: branch name and commit list
2. `COMPLETED`: checklist mapped to sprint items
3. `VERIFICATION`: exact commands run and pass/fail output
4. `MANUAL REVIEW NEEDED`: any auth/security diffs or env vars the human must inspect