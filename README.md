# OBSCURA — Digital Investigation & Intelligence Platform

OBSCURA is a production-grade digital investigation and intelligence workspace engineered with strict TypeScript, React 19, Fastify, Drizzle ORM, and PostgreSQL. Every core investigative engine — incremental cryptographic hashing, graph analytics & force layout, multi-timezone timeline reconstruction, BM25F positional search, deterministic contradiction detection, ACH competing hypothesis evaluation, and multi-page PDF 1.4 generation — is custom-engineered in framework-independent TypeScript inside `@obscura/core`.

## Build Status: Phase 8 — Release Ready (All 8 Phases Complete & Verified)

### Core Capabilities

- **Modular Monorepo Architecture (`pnpm` Workspaces)**: Strict separation across `@obscura/shared` (domain models & Zod schemas), `@obscura/core` (8 framework-independent algorithmic engines), `@obscura/database` (21-table normalized PostgreSQL schema + idempotent SQL migrations), `@obscura/storage` (isolated UUID blob storage), `@obscura/ui` (custom dark forensic components — zero native `<select>`, zero native range sliders, zero browser HTML5 validation popups), `@obscura/workers` (typed Web Worker protocols), `@obscura/api` (Fastify REST backend), and `@obscura/web` (React 19 code-split SPA).
- **Investigation Management**: Isolated workspaces with full lifecycle (create, inspect, edit, categorize, tag, progress, search, filter, sort, paginate, archive, reopen, duplicate, title-confirmed delete) and analyst notes tagged by explicit epistemic class (`verified_fact`, `source_reported`, `observation`, `assumption`, `inference`, `hypothesis`).
- **Evidence Management Engine (`@obscura/core/evidence-engine` + `@obscura/storage`)**: Web Worker chunked FIPS 180-4 SHA-256 hashing (`114 MiB/s` pure TS, $O(1)$ memory), multipart upload with magic-byte MIME verification, filename path-traversal sanitization, immutable original-byte storage separated from derived text/metadata extracts (TXT, EML, CSV, JSON, JPEG/PNG EXIF, PDF text streams), duplicate-hash detection, live integrity verification, sandboxed downloads, and split-pane Evidence Inspector.
- **Relationship Graph Engine & Entity Explorer (`@obscura/core/graph-engine`)**: Dual-indexed adjacency graph, BFS/DFS, unweighted shortest path, multi-hop rings, connected components, degree & Brandes betweenness centrality (with safety cap), directed cycle detection, immutable subgraph extraction, Web Worker force-directed layout, D3-zoom interactive canvas, layout persistence, and Entity Explorer.
- **Timeline Reconstruction Engine (`@obscura/core/timeline-engine`)**: Explicit IANA DST timezone resolution (cached `Intl.DateTimeFormat`), `UNSPECIFIED` timezone `[-14h, +12h]` uncertainty expansion, `established` vs `estimated` vs `unanchored` ordering, greedy swimlane packing, sweep-line overlap & impossible-location conflict detection, missing-period gap detection, and Event Inspector.
- **Investigation Search Engine (`@obscura/core/search-engine`)**: Positional field-weighted inverted index with BM25F relevance ranking across investigations, evidence + extracted text, entities, relationships, events, hypotheses, and notes; exact `"quoted phrases"`, `-excluded` terms, bounded Damerau-Levenshtein fuzzy typo recovery, safe highlight spans, prefix autocomplete `suggest()`, and persistent search history.
- **Contradiction & Inconsistency Detection Engine (`@obscura/core/contradiction-engine`)**: 7 deterministic built-in rules + 4 safe declarative custom investigator rule templates (zero dynamic JS execution), fingerprint-preserving triage across re-runs, side-by-side differing-field breakdowns, false-positive guidance, and audited human review (`confirmed` / `dismissed_false_positive` / `unresolved`).
- **Hypothesis Management & ACH Matrix (`@obscura/core/hypothesis-engine`)**: Structured hypotheses with assumptions, unresolved questions, epistemic warnings (never fabricating probabilities), append-only revision histories, relational evidence stance links (`supports` / `contradicts` / `contextual`), `409 Conflict` deletion protection on cited evidence, and Analysis of Competing Hypotheses (ACH) diagnosticity comparison matrix.
- **Reports, Verified Backups & Fictional Demonstration Mode (`@obscura/core/report-engine`)**:
  - 10-section traceable dossier builder with `[EV-###]` evidence citation codes, strict epistemic separation, custom zero-dependency multi-page A4 PDF 1.4 writer, and structured JSON export (`/reports`).
  - Canonical sorted-key SHA-256 checksummed investigation backup archives with timing-safe tamper-rejecting transactional restore.
  - Isolated fictional demonstration case (*Operation Glass Harbor — MV Albatross Cold-Chain Diversion*, `isDemo: true`: 22 evidence items, 14 entities, 18 relationships, 16 multi-timezone events, 3 competing hypotheses, 12 auto-detected discrepancies), one-click isolated reset, and interactive 8-step Guided Tour.
- **Audit Trail, Persistent Undo/Redo & Accessibility**: Append-only operational ledger with automatic credential redaction, explicit provenance badges, virtualized scrolling (`VirtualList`), persistent command-stack Undo/Redo (`Ctrl+Z` / `Ctrl+Shift+Z`), skip-to-content navigation, modal focus trapping/restoration, and keyboard navigation.

---

## Performance Highlights (`pnpm bench`)

Measured directly against compiled production JavaScript (`Node v24.16.0`, see [docs/benchmarks.md](docs/benchmarks.md)):

- **Graph Engine (1,000 nodes / 3,500 edges)**: BFS `0.92 ms` · Shortest Path `0.29 ms` · Directed Cycles `0.87 ms` · Brandes Betweenness (300 nodes) `171.16 ms`.
- **Search Engine (2,000 multi-field documents)**: Index Build `104.07 ms` (`19,218 docs/s`) · BM25F Query `6.25 ms` · Phrase Query `1.44 ms` · Fuzzy Query `3.88 ms` · Incremental Upsert `0.02 ms`.
- **Timeline Engine (1,500 multi-timezone events)**: Full reconstruction + sweep-line anomaly detection `37.85 ms` (`39,630 events/s`, **8.1× faster** after formatter caching).
- **Evidence Engine (`IncrementalSha256`)**: `10 MiB` chunked stream in `87.71 ms` (`114.0 MiB/s`, `0.73 MiB` heap delta).
- **Report Engine + PDF 1.4 Writer**: 100-evidence / 60-entity / 80-event dossier rendered to 40-page PDF (`359.9 KiB`) in `44.81 ms`.
- **Frontend Production Bundle**: Route-level `React.lazy` splitting + Vite `manualChunks` — initial shell entry `61.85 kB` (`18.54 kB` gzip), zero chunks above `500 kB`.

---

## Prerequisites

- **Node.js** `>= 22.0.0`
- **pnpm** `>= 10.0.0`
- **Optional**: Docker Desktop (for external PostgreSQL 16 via `docker-compose.yml`). Without Docker, OBSCURA runs persistent embedded PostgreSQL (`PGlite`) in `infrastructure/storage/pgdata` automatically.

## Installation & Local Development Setup

```bash
# 1. Install dependencies across all workspaces
pnpm install

# 2. Configure environment variables (optional; defaults work out of the box)
cp .env.example .env

# 3. (Optional) Start PostgreSQL 16 via Docker Compose instead of embedded PGlite
# docker compose up -d postgres
# Then set DATABASE_URL=postgres://obscura:obscura_dev_password@127.0.0.1:5432/obscura in .env

# 4. Apply idempotent SQL migrations
pnpm db:migrate

# 5. Build all packages and apps
pnpm build

# 6. Start API (http://127.0.0.1:3001) and Web Client (http://127.0.0.1:5173)
pnpm dev
```

Open `http://127.0.0.1:5173`, register a local investigator account, and either create an investigation or click **Launch Guided Demo Tour** from the Command Center.

## Production Deployment Notes

1. Provision PostgreSQL 16+ with TLS enabled and set `DATABASE_URL` to the production connection string (`postgres://...`).
2. Configure `NODE_ENV=production`, `CORS_ORIGIN` (exact frontend HTTPS origin), `STORAGE_ROOT` (persistent volume outside any web root), and `MAX_UPLOAD_BYTES`.
3. Build production artifacts with `pnpm build`:
   - Serve `apps/web/dist/` from a static CDN or reverse proxy (Nginx / Caddy / Cloudflare) with SPA fallback to `index.html` and `/api/*` proxied to the Fastify API.
   - Run `pnpm db:migrate` followed by `node apps/api/dist/server.js` behind TLS termination.
4. Ensure regular encrypted backups of both PostgreSQL and `STORAGE_ROOT` (original evidence blobs).

---

## Verification, Benchmarking & Testing Commands

```bash
pnpm typecheck   # Strict TypeScript check across all 8 workspaces
pnpm build       # Production build across all packages, workers, API, and code-split web app
pnpm test        # Unit (shared, storage, 8 core engines), database, React UI, and API integration tests
pnpm test:e2e    # Playwright end-to-end browser workflow suite (tests/e2e/obscura.e2e.spec.ts)
pnpm bench       # Reproducible algorithmic performance benchmarks across all core engines
```

## Documentation Index

- [Technical Architecture & Design Decisions](docs/architecture.md)
- [Database Schema & Integrity Policies](docs/database-schema.md)
- [REST API Reference](docs/api.md)
- [Evidence Engine & Algorithms](docs/evidence-engine.md)
- [Graph Engine & Algorithms](docs/graph-engine.md)
- [Timeline Engine & Algorithms](docs/timeline-engine.md)
- [Search Engine & Algorithms](docs/search-engine.md)
- [Contradiction Detection Engine & Rules](docs/contradiction-engine.md)
- [Hypothesis Engine & ACH Matrix](docs/hypothesis-engine.md)
- [Report Generation, Backup/Restore & Demo Mode](docs/reporting-and-demo.md)
- [Performance Benchmarks & Optimizations](docs/benchmarks.md)
- [Testing & Quality Assurance Guide](docs/testing.md)
- [Security Architecture & Controls](docs/security.md)
- [Known Limitations, Security Boundaries & Roadmap](docs/known-limitations.md)
