# Inbox Triage

A small, complete Next.js app that shows how I work on a Next.js + TypeScript + PostgreSQL codebase:
an AI feature that returns **structured, validated results**, **loading states** that tell the user what is happening,
a **performance fix measured before and after**, and changes delivered as **reviewable pull requests with CI**.

Customer support messages come in; Claude or OpenAI turns each one into a category, priority, sentiment, summary,
suggested reply and extracted entities; the app saves the result in Postgres and shows it in an inbox.

| Single message | Batch, streaming |
|---|---|
| ![Structured triage result](docs/screenshots/triage-result.png) | ![Batch triage in progress](docs/screenshots/batch-running.png) |

![Inbox](docs/screenshots/inbox.png)

> Screenshots were taken with the offline mock provider (keyword rules, no API key), so the summaries are simple.
> With `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` set, the same pages run on the real models.

## What it demonstrates

### 1. AI feature with structured output (OpenAI or Claude)

[`src/lib/ai`](src/lib/ai) · [PR #1](https://github.com/tpaine1737/nextjs-ai-showcase/pull/1)

```mermaid
flowchart LR
  F[Form / batch item] --> A[Server action or route handler]
  A --> Z1[Zod: validate input]
  Z1 --> P{Provider}
  P -->|Anthropic SDK| C[Claude, structured outputs]
  P -->|OpenAI SDK| O[OpenAI Responses, strict json_schema]
  P -->|no key| M[Offline mock]
  C & O & M --> V[Zod: validate answer + business rules]
  V -->|valid| DB[(Postgres, one transaction)]
  V -->|invalid| R[Retry once with the problems as feedback]
  R --> P
```

- **One schema, two providers.** The same Zod schema is sent to Claude (`output_config.format` via
  `betaZodOutputFormat`) and to OpenAI (`zodTextFormat`, strict `json_schema`), so decoding is constrained on both.
  `AI_PROVIDER` switches between them; without a key the app falls back to an offline mock.
- **Nothing unvalidated is saved.** Every answer is checked again in code for what a decoder cannot enforce:
  lengths, and that order ids, emails and amounts actually appear in the message (no invented data).
  An invalid answer is retried once with the validation problems as feedback, then reported as an error.
- **Failure handling.** Per-attempt timeout, cancellation from the caller, SDK errors mapped to typed codes
  (`rate_limited`, `auth`, `timeout`, `refused`, ...) and short, user-safe messages. Claude refusals fall back
  server-side to another model. API keys stay on the server.
- **Idempotent submit.** The form carries an idempotency key, so a double click cannot create two records.

### 2. Loading, empty and error states

- `loading.tsx` skeletons for the inbox and the detail page; the inbox stats stream in their own `<Suspense>`
  boundary so the list never waits for counts (Next.js 16 Cache Components + Partial Prerendering).
- The form shows a pending button, disables its fields and announces progress (`aria-live`); errors keep what the
  user typed.
- Batch triage streams one NDJSON event per step from a route handler: per-row status, a progress bar, results as
  they finish, and a Cancel button that closes the connection so the server stops the calls still in flight
  ([PR #2](https://github.com/tpaine1737/nextjs-ai-showcase/pull/2)).
- Empty inbox, not-found message and a route-level error boundary with retry.

### 3. Performance, measured

[PR #3](https://github.com/tpaine1737/nextjs-ai-showcase/pull/3) · full report with `EXPLAIN ANALYZE` plans in
[`docs/perf-results.md`](docs/perf-results.md)

The first inbox version used page numbers with `OFFSET`, loaded each row's triage in its own query (N+1) and
counted the whole table on every request: 27 queries per page. The fix is one `JOIN` with filters in SQL,
keyset pagination on `(created_at, id)`, two indexes, and the counts moved into a separately streamed component.

`npm run bench`, 20,000 rows, median of 30 runs, time until the list can render:

| Scenario | Before | Query rewrite only | Rewrite + indexes | Speed-up | Queries per load |
|---|---|---|---|---|---|
| First page, no filter | 6.1 ms | 8.4 ms | 0.5 ms | 12x | 27 → 1 |
| Page 400, no filter | 8.3 ms | 5.8 ms | 0.5 ms | 16x | 27 → 1 |
| Bug + urgent, first page | 8.5 ms | 3.0 ms | 0.7 ms | 12x | 27 → 1 |
| Billing, page 40 | 9.5 ms | 4.1 ms | 0.6 ms | 16x | 27 → 1 |

Two things the numbers say: the query rewrite alone made the first page *slower* (sorting a join without an
index), and the index is what turns every page into a short index scan. These run on PGlite in-process; on a
networked Postgres each of the 26 extra round trips also pays network latency, so the real gap is larger.
Keyset cursors are compared at millisecond precision, so `created_at` is stored as `timestamptz(3)`; a test
inserts rows within the same millisecond to make sure no row is skipped.

### 4. How changes are delivered

Each feature is a pull request with what changed, why, and how it was tested, and CI runs
lint, type check, tests and a production build on every PR ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)).
32 Vitest tests cover input and output validation, the retry path, timeouts and cancellation, provider wiring
against the real SDK helpers, the idempotent save, the concurrency pool, the NDJSON stream and keyset pagination.

## Stack

| | |
|---|---|
| Framework | Next.js 16 (App Router, Server Actions, route handlers, Cache Components), React 19, TypeScript strict |
| Database | PostgreSQL via Drizzle ORM. PGlite (Postgres in WASM) when `DATABASE_URL` is unset, so it runs with no setup |
| AI | `@anthropic-ai/sdk` (Claude, structured outputs) and `openai` (Responses API), Zod 4 schemas |
| UI | Tailwind CSS 4, dark mode |
| Quality | Vitest, ESLint, GitHub Actions, a reproducible benchmark and screenshot script |

## Run it

```bash
npm install
npm run seed
npm run dev
```

Open http://localhost:3000. Without API keys the offline mock provider answers. To use a real model, copy
`.env.example` to `.env.local` and set `ANTHROPIC_API_KEY` (Claude, default `claude-opus-5-5`) or
`OPENAI_API_KEY` (default `gpt-5.4-mini`). To use a Postgres server instead of PGlite, set `DATABASE_URL`;
migrations run on startup.

```bash
npm test
npm run bench
```

## Layout

```
src/app/                 pages, server action, /api/batch route handler
src/lib/ai/              schema, prompt, providers (anthropic, openai, mock), runTriage
src/lib/inbox.ts         inbox queries (keyset JOIN, stats, detail)
src/lib/batch.ts         batch stream with bounded concurrency
src/db/                  Drizzle schema, migrations, PGlite / Postgres client
scripts/bench/           benchmark and the pre-PR query it compares against
tests/                   Vitest suites
```

## Related work

- **Next.js 16 internal tool (private code).** In my previous role as an Automation Engineer I built a
  Next.js 16 App Router + TypeScript tool for bulk URL checks and CSV/XLSX merging with column mapping. Its route
  handlers stream progress to the UI while up to 100 checks run in parallel with timeouts, cancel the work when the
  user leaves the page, and keep a job history dashboard; it also ships as a desktop app through Tauri.
  The batch page in this repo uses the same streaming and cancellation pattern.
- [amazon-reviews-rag-study](https://github.com/tpaine1737/amazon-reviews-rag-study): a RAG system over Amazon
  reviews with a baseline, pre-registered experiments and a held-out test.
- [scale-true-room-staging](https://github.com/tpaine1737/scale-true-room-staging): image generation with a
  measured verification loop (mean size error 13.5% prompt-only vs 2.4% with the full pipeline).

## Limits

This is a demo: there is no authentication, and the mock provider is keyword rules rather than a model.
The Claude and OpenAI adapters are tested with stubbed SDK clients (the real schema helpers, no live API calls).
Tests and the benchmark run on PGlite; the Postgres server path uses the same Drizzle queries through the
`postgres` driver but is not exercised in CI.
