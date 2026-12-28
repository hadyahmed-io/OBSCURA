# OBSCURA Testing & Quality Assurance Guide

OBSCURA enforces automated testing across four layers: pure algorithmic unit tests, PostgreSQL/Drizzle persistence tests, Fastify HTTP integration & security boundary tests, and Playwright end-to-end browser workflows.

## 1. Quick Commands

```bash
# Run all unit, UI, and API integration tests across every workspace
pnpm test

# Run individual layers
pnpm test:unit          # @obscura/shared, @obscura/core (8 engines), @obscura/database
pnpm test:api           # @obscura/api (8 integration suites against in-memory PGlite)
pnpm test:web           # @obscura/web (React Testing Library + jsdom)
pnpm test:e2e           # Playwright full browser E2E suite (tests/e2e/)

# Type checking, production builds & performance benchmarks
pnpm typecheck
pnpm build
pnpm bench
```

---

## 2. Test Architecture & Coverage Map

### Layer 1 — Pure Core Algorithmic & Shared Unit Tests

- **`@obscura/shared`** ([shared.test.ts](../packages/shared/src/shared.test.ts)): Zod schema validation, password/email rules, tag deduplication, pagination math, file-size formatters.
- **`@obscura/storage`** ([local-storage.test.ts](../infrastructure/storage/src/local-storage.test.ts)): Isolated UUID blob storage, path-traversal prevention, read/verify/delete lifecycle.
- **`@obscura/core` (All 8 Custom Engines)**:
  - `audit-engine/audit-engine.test.ts`: Redacted diffs, sensitive field scrubbing, deterministic before/after summaries.
  - `evidence-engine/evidence-engine.test.ts`: FIPS 180-4 `IncrementalSha256` vectors (empty, NIST vectors, chunked streaming), magic-byte MIME detection, EML/CSV/JSON/EXIF/PDF extractors.
  - `graph-engine/graph-engine.test.ts` & `graph-edge-cases.test.ts`: BFS, DFS, shortest path, multi-hop rings, connected components, degree & Brandes betweenness centrality, cycle detection, subgraph extraction, pinned force layout, disconnected components, and 1,000-node scaling + safety cap.
  - `timeline-engine/timeline-engine.test.ts`: Explicit IANA DST transitions, `UNSPECIFIED` timezone `[-14h, +12h]` uncertainty bounds, precision intervals, greedy swimlanes, sweep-line overlaps, impossible concurrent locations, missing-period gaps.
  - `search-engine/search-engine.test.ts`: Unicode `NFKD` tokenization with character offsets, BM25F field weighting, exact phrase intersection, `-excluded` terms, bounded Damerau-Levenshtein fuzzy typo recovery, safe highlight spans, `suggest()`.
  - `contradiction-engine/contradiction-engine.test.ts`: All 7 built-in deterministic rules, explainable field diffs, fingerprint stability, and 4 safe declarative custom rule templates.
  - `hypothesis-engine/hypothesis-engine.test.ts`: Structural epistemic warnings, zero fabricated probabilities, ACH diagnostic evidence matrix sorting, monotonic revision diffs.
  - `report-engine/report-engine.test.ts`: `[EV-###]` citation registry, epistemic note segregation, unanchored event handling, binary PDF 1.4 header/EOF/xref integrity.

### Layer 2 — Database & Migration Tests

- **`@obscura/database`** ([database.test.ts](../infrastructure/database/src/database.test.ts)): Applies all SQL migrations idempotently onto clean PostgreSQL (`PGlite`), verifies table creation, foreign keys, and health checks.

### Layer 3 — Fastify API Integration & Edge-Case Tests (`@obscura/api`)

Runs sequentially (`pool: 'forks', fileParallelism: false` in `apps/api/vitest.config.ts`) against fresh ephemeral in-memory PostgreSQL (`DATABASE_URL: ':memory:'`) instances per test:

1. `api.test.ts`: Security headers, auth/scrypt, CSRF, sessions, investigation CRUD, notes, duplication, safeguarded deletion, audit trail, cross-user isolation.
2. `evidence-api.test.ts`: Multipart uploads, SHA-256 verification, CSV extraction, duplicate-hash detection, tampering verification, safe non-inline HTML downloads.
3. `graph-api.test.ts`: Entity CRUD, typed relationships, evidence backing, layout persistence, isolation.
4. `timeline-api.test.ts`: Multi-timezone event CRUD, entity/evidence linking, temporal conflict reconstruction, isolation.
5. `analysis-search-api.test.ts`: BM25F search, phrase/fuzzy queries, suggestions, contradiction analysis execution, triage persistence across re-runs, custom rules.
6. `hypothesis-api.test.ts`: Hypothesis CRUD, relational evidence stances, `409 Conflict` deletion safeguard on cited evidence, revision snapshots, search indexing.
7. `report-demo-api.test.ts`: JSON/PDF dossier export, canonical SHA-256 backup/restore, tampered checksum rejection (`400`), idempotent demo seed, isolated demo reset.
8. `edge-cases-api.test.ts`: Empty investigations across all modules, cross-user isolation across all routes, CSRF enforcement, path-traversal filename sanitization, duplicate binary uploads, oversized upload rejection (`413`), concurrent parallel mutations, malformed payload `400 VALIDATION_ERROR`.

9. `data-integrity-api.test.ts`: failures that once lost or corrupted data, among them dangling references after deleting, non-Latin file names, sessions after a password change, and decisions about conflicts in backups.

### Layer 4 — Frontend Component & Playwright E2E Tests

- **`@obscura/web`** (`App.test.tsx`, `VirtualList.test.tsx`): Route auth guards, inline Zod form validation, navigation, session handling (`session.test.ts`), map label placement, time zone conversion, 2,000-row virtual scroll DOM windowing, and Modal ARIA + Escape keyboard accessibility.
- **Playwright E2E** ([tests/e2e/obscura.e2e.spec.ts](../tests/e2e/obscura.e2e.spec.ts)): Drives real Chromium end-to-end against live Vite + Fastify servers:
  - One case from start to finish: account → evidence → person → events in two places at once → conflict found and settled → theory → search → report as PDF and data → backup restored with the decision intact → activity.
  - The example case: tour, counts, and starting it over without touching another case.
  - Large uploads, including Arabic file names and text (`large-uploads.e2e.spec.ts`).
  - The server these tests start keeps its data in a temporary folder. If Obscura is already running, the tests use that one instead, so stop it first to keep test accounts out of your data.

## 3. Troubleshooting Playwright Locally

`playwright.config.ts` automatically detects any existing `chromium-*` installation in the local Playwright cache (`%LOCALAPPDATA%\ms-playwright` on Windows or `~/.cache/ms-playwright` on Linux/macOS). On a fresh CI environment, install Chromium once via:

```bash
pnpm exec playwright install chromium
pnpm test:e2e
```
