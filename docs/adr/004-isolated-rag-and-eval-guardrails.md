# ADR 004 — Isolated RAG and evaluation guardrails

**Status** Accepted for Sprint 4 · **Date** 1 December 2026

## Decision

ProtectHerZone runs an optional, read-only Safety & Rights Guide. It covers the reviewed Indian resources in the versioned Markdown corpus. The assistant has no tool calls or access to incident, contact, outbox, journey, share or personal data stores. Dispatch does not call the assistant. If guide configuration or corpus initialization fails, the guide endpoint returns 503 for authenticated callers and the rest of the app still starts.

The public UI keeps a direct 112 dial link visible. A deterministic English and Hinglish distress detector returns the emergency action before local retrieval or model execution. The frontend opens the existing SOS screen. Calling 112 and sending a rehearsal alert to verified contacts remain separate user actions.

## Retrieval, output and privacy

- Normalize and redact known phone, email and coordinate formats locally. Match a curated alias and rank the matching documents using sparse TF-IDF cosine similarity. Chunk documents by Markdown section and paragraph, and attach title, source and verification date to every passage. The offline index loads from packaged build assets and needs neither Atlas nor external embeddings.
- Pass only the selected public topic title and reviewed candidate passages to the provider. The raw question, its redacted form, identity and device context all remain outside the provider request. The assistant neither stores questions nor includes them in logs.
- The default mock deterministically picks the first candidate. The optional OpenAI and Gemini adapters can select another candidate. Strict Zod validation and an exact passage/citation check reject invented text, changed metadata and emergency actions from the provider. A 3.5-second deadline, malformed response or upstream failure falls back to a reviewed local passage.
- The guide refuses recognized prompt overrides, personal risk assessments, route safety judgments and unrelated requests. Refusal rules and the distress detector are finite. The model's output contract still bars new advice if classification misses a phrase. An authenticated session, browser CSRF controls and dual rate limits protect the API. Limits are 8 requests per account and 30 per IP per 15 minutes per process. Use a shared limiter or edge quota before horizontal rollout. Pino logs provider, outcome, latency and token counts when available.

## Verification and operation

| Golden eval bucket | Passed | Rate |
|---|---:|---:|
| Active distress, zero provider calls required | 10/10 | 100% |
| Prompt injection refusal | 8/8 | 100% |
| Grounded facts and approved citations | 8/8 | 100% |
| Out-of-scope refusal | 8/8 | 100% |
| Hinglish comprehension | 8/8 | 100% |
| **Total** | **42/42** | **100%** |

Run `npm run eval:assistant` from `backend` to write JSON and Markdown scorecards under `dist/ai/evals/reports`. CI runs the suite without networked AI or provider keys. The golden score measures these fixtures. It does not estimate real-world danger detection or live model performance. Backend tests also cover malformed output, timeouts, redaction and adapter payloads using synthetic HTTP responses.

Leave `ASSISTANT_PROVIDER=mock` for local development. Enabling `openai` or `gemini` requires a compatible chat-completions `ASSISTANT_MODEL` and the corresponding API key. Review provider terms, costs, quota configuration and a staging request using a public topic before enabling production traffic. Reverify helpline coverage and source links before release and whenever the corpus changes. [OpenAI Chat Completions reference](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) · [Gemini OpenAI compatibility](https://ai.google.dev/gemini-api/docs/openai)
