# Obscura

Obscura is a workspace for investigating something: a missing shipment, a money trail, a story. It keeps the evidence, the people, the events and the theories of a case together, shows where they disagree, and turns the case into a report.

It runs on your own computer. Nothing is sent anywhere.

## Screenshots

Taken with the made-up example case.

| Home | Connections |
| :---: | :---: |
| ![Home](docs/screenshots/home.png) | ![Connections](docs/screenshots/connections.png) |

| Timeline | Conflicts |
| :---: | :---: |
| ![Timeline](docs/screenshots/timeline.png) | ![Conflicts](docs/screenshots/conflicts.png) |

## What you can do with it

- **Evidence.** Add files or written records. Originals are kept exactly as they were added, and a checksum shows whether a file is still the same. The text in TXT, EML, CSV, JSON and PDF files can be searched.
- **People and things.** Record people, organisations, places, vehicles, devices and accounts, with other names and details.
- **Connections.** See who is linked to whom on a map, which evidence backs each link, the shortest path between two of them, and patterns such as loops.
- **Timeline.** Put events from different sources and time zones in one order, drawn to scale. Gaps, uncertain dates and impossible overlaps are pointed out.
- **Conflicts.** Compare all records for things that cannot both be true, such as one person in two places at once. You decide whether each is a real conflict, and why. You can add your own rules.
- **Theories.** Write down the possible explanations and mark each piece of evidence as for or against them. The comparison shows which evidence tells the theories apart. Obscura never invents a probability.
- **Search.** Search every case at once, including the text inside files. Misspelled names are found too.
- **Report.** Print the case, download it as a PDF, or download it as data. Evidence keeps its number (`EV-001`) throughout.
- **Backup.** Save a case to one file and restore it here or on another computer. Original files are not part of a backup.
- **Undo, activity log, light and dark colours, phone and desktop layouts, full keyboard use.**

A made-up example case with an eight-step tour is included. It can be started over at any time without touching other cases.

---

## How it is built

A pnpm workspace in strict TypeScript.

| Part | What it is |
| --- | --- |
| `apps/web` | React 19 client, Tailwind 4, one bundle per page |
| `apps/api` | Fastify 5 server |
| `packages/core` | The engines: evidence, map, timeline, search, conflicts, theories, reports, activity. No framework, no runtime dependencies |
| `packages/shared` | Types, validation and the words shown for every stored value |
| `packages/ui` | The controls used throughout the client |
| `packages/workers` | Web Workers for hashing and map layout |
| `infrastructure/database` | Drizzle schema and migrations, for embedded or external PostgreSQL |
| `infrastructure/storage` | Storage for original files |

The look is a cyanotype, the blueprint process: Prussian blue on white paper. Colours, type and spacing are tokens in `apps/web/src/styles/index.css`. Fonts are bundled.

---

## Speed

`pnpm bench` measures every engine. Searching 2,000 records takes a few milliseconds, and a 47-page report about 40. Details are in [docs/benchmarks.md](docs/benchmarks.md).

---

## Prerequisites

- **Node.js** `>= 22.0.0`
- **pnpm** `>= 10.0.0`
- **Optional**: Docker Desktop (for external PostgreSQL 16 via `docker-compose.yml`). Without Docker, Obscura runs persistent embedded PostgreSQL (`PGlite`) in `infrastructure/storage/pgdata` automatically.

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

Open `http://127.0.0.1:5173`, create an account, and either start a case or choose **Look around an example**.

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
