# OBSCURA — Technical Architecture & Implementation Plan

## 1. System Overview

OBSCURA is a digital investigation and intelligence platform engineered as a strict-TypeScript monorepo (`pnpm` workspaces). Core analytical engines live in framework-independent packages (`@obscura/core`, `@obscura/shared`) so that graph algorithms, temporal reasoning, full-text indexing, contradiction detection, hypothesis evaluation, and audit logging can be executed in Node.js, Web Workers, or standalone test harnesses without coupling to React or HTTP transport.

## 2. Repository Structure

```text
obscura/
├── apps/
│   ├── api/                 # @obscura/api — Fastify REST API, auth/sessions, transactional services
│   └── web/                 # @obscura/web — React 19, Vite, Tailwind CSS v4, React Router, Zustand
│
├── packages/
│   ├── shared/              # @obscura/shared — Domain types, Zod boundary schemas, pure utilities
│   ├── core/                # @obscura/core — Framework-independent engines
│   │   └── src/
│   │       ├── audit-engine/         # [Phase 1] Canonical diffing, redaction, audit event builder
│   │       ├── evidence-engine/      # [Phase 2] Hashing, file-type & metadata/text pipelines
│   │       ├── graph-engine/         # [Phase 3] Adjacency indexing, BFS/DFS, paths, centrality, cycles
│   │       ├── timeline-engine/      # [Phase 4] Uncertain temporal intervals, TZ handling, ordering
│   │       ├── search-engine/        # [Phase 5] Tokenizer, inverted index, TF-IDF/BM25, fuzzy match
│   │       ├── contradiction-engine/ # [Phase 5] Deterministic rule engine & explainable conflict reports
│   │       └── hypothesis-engine/    # [Phase 6] Competing hypothesis matrix & epistemic lineage
│   └── ui/                  # @obscura/ui — Dark forensic design primitives & accessible controls
│
├── infrastructure/
│   ├── database/            # @obscura/database — Drizzle PostgreSQL schema, SQL migrations, dual driver
│   ├── storage/             # @obscura/storage — Isolated file storage boundary (Phase 2) & local data
│   └── workers/             # @obscura/workers — Typed Web Worker RPC & cancellation contracts
│
├── docs/                    # Architecture, schema, security, algorithms, benchmarks
└── tests/                   # End-to-end and cross-package test suites
```

## 3. Key Architecture Decisions (ADRs)

### ADR-001: Dual-Driver Genuine PostgreSQL (`node-postgres` + `PGlite`) via Drizzle ORM
- **Decision**: Define the entire schema strictly with `drizzle-orm/pg-core` (PostgreSQL types, foreign keys, `jsonb`, indexes, transactions). In `@obscura/database`, provide a unified driver factory that connects to standard PostgreSQL (`pg`) when `DATABASE_URL` uses `postgres://` or `postgresql://`, and runs embedded PostgreSQL via `@electric-sql/pglite` when `DATABASE_URL` uses `pglite://` or `:memory:` (default for zero-setup single-developer mode and isolated integration tests).
- **Tradeoff**: Both modes execute the exact same versioned PostgreSQL DDL migrations (`infrastructure/database/src/migrations/`), guaranteeing zero schema drift between local development, automated tests, and Docker/production PostgreSQL.
- **Limitation**: `PGlite` runs single-process in-memory/filesystem WASM PostgreSQL; multi-instance horizontal deployments must use external PostgreSQL (`docker-compose.yml` or managed Postgres).

### ADR-002: Pure Engine Separation (`@obscura/core` + `@obscura/shared`)
- **Decision**: All algorithmic engines depend exclusively on `@obscura/shared` and standard Web/ES2022 APIs. No React, DOM, Fastify, or Drizzle imports are permitted inside `@obscura/core`.
- **Benefit**: Every core engine can run identically inside Web Workers on the client, inside Node.js background jobs on the server, and inside fast deterministic Vitest unit tests.

### ADR-003: Server-Side Opaque Sessions + Synchronizer CSRF Tokens
- **Decision**: Use `crypto.scrypt` password hashing (per-user 16-byte salt, timing-safe comparison), server-side opaque 32-byte session tokens stored only as SHA-256 hashes in PostgreSQL `sessions`, `HttpOnly` + `SameSite=Lax` cookies, and per-session `X-CSRF-Token` validation on all mutating HTTP verbs (`POST`, `PUT`, `PATCH`, `DELETE`).
- **Benefit**: Instant session revocation, zero JWT revocation gaps, protection against XSS token theft and cross-site request forgery.

### ADR-004: Epistemic & Provenance Separation
- **Decision**: Immutable source records (uploaded evidence blobs, SHA-256 digests, `evidence_versions`) are stored separately from derived data (`extracted_contents`), analyst annotations (`investigation_notes`), analytical findings (`inconsistencies`), and structured hypotheses (`hypotheses`). Every note and hypothesis carries an explicit epistemic classification (`verified`, `source_reported`, `observation`, `assumption`, `inference`, `hypothesis`).
- **Audit Integrity**: `audit_events` is append-only; its `investigation_id` foreign key uses `ON DELETE SET NULL` so deleting an investigation still preserves the audit record of that deletion.

### ADR-005: Incremental Multi-Phase Roadmap
1. **Phase 1 — Foundation** *(Current)*: Monorepo, strict TS, normalized PostgreSQL schema & migrations, Fastify API, scrypt/session/CSRF auth, Investigation Management (CRUD, archive, reopen, duplicate, safeguards, tags, notes, progress, search/filter/sort/pagination), Audit Trail (`@obscura/core/audit-engine`), reusable forensic UI library (`@obscura/ui`), 12-section persistent navigation, Command Center, Investigation Workspace, Activity Log, Settings, Command Palette, unit + integration + UI tests.
2. **Phase 2 — Evidence System**: Chunked/streaming upload, Web Crypto & server SHA-256 verification, isolated file storage, modular extractor pipeline (text, metadata, PDF, CSV/JSON, image EXIF), Evidence Repository & Inspector, immutable version tracking.
3. **Phase 3 — Graph Engine**: Custom adjacency-indexed graph engine (BFS, DFS, shortest path, connected components, degree/betweenness centrality, cycle detection, subgraph extraction), Web Worker offloading, interactive D3/Cytoscape graph explorer, layout persistence.
4. **Phase 4 — Timeline Engine**: Uncertain temporal interval model, explicit timezone semantics, concurrent/duration rendering, gap & chronological-impossibility detection, entity/evidence-scoped timelines.
5. **Phase 5 — Search & Contradiction Engines**: Custom inverted index with TF-IDF/BM25 ranking, phrase & Levenshtein fuzzy search, Web Worker indexing; deterministic rule-based contradiction detection with explainable diffs and investigator review workflow.
6. **Phase 6 — Hypotheses & Full Audit**: Structured competing hypothesis matrix, supporting/contradicting evidence links, revision history, full diff inspection & undo/redo support.
7. **Phase 7 — Reports & Demonstration**: Structured PDF & JSON report generator preserving provenance/epistemic boundaries; isolated fictional demonstration investigation (`is_demo = true`) with guided interactive tour and one-click reset.
8. **Phase 8 — Optimization & Release**: Benchmarks, virtualized large-dataset rendering, memory profiling, Playwright E2E suite, accessibility & security review.
