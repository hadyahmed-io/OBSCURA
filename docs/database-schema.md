# OBSCURA — Database Schema & Data Integrity Policies

All tables are defined in `infrastructure/database/src/schema/` using Drizzle ORM (`drizzle-orm/pg-core`) and created via idempotent PostgreSQL DDL migrations (`infrastructure/database/src/migrations/0001_initial_schema.sql`).

## Core Tables

| Table | Purpose | Primary Keys & Indexes |
| --- | --- | --- |
| `users` | Authenticated investigators and roles | PK `id`, UNIQUE `email` |
| `sessions` | Server-side session tokens (SHA-256 hashed) & CSRF tokens | PK `id`, UNIQUE `token_hash`, IDX `(user_id, expires_at)` |
| `investigations` | Top-level isolated investigation workspaces | PK `id`, IDX `(owner_id, status, updated_at DESC)`, IDX `is_demo` |
| `investigation_notes` | Structured analyst notes with epistemic labels | PK `id`, IDX `(investigation_id, updated_at DESC)` |
| `evidence` | Primary evidence metadata & provenance records | PK `id`, IDX `(investigation_id, imported_at DESC)`, IDX `sha256_hash` |
| `evidence_versions` | Immutable original & revision snapshots | PK `id`, UNIQUE `(evidence_id, version_number)` |
| `extracted_contents` | Derived text & parsed metadata separated from source files | PK `id`, IDX `(evidence_id, processor_name)` |
| `entities` | Typed investigative nodes (person, org, location, device, etc.) | PK `id`, IDX `(investigation_id, entity_type)`, IDX `(investigation_id, name)` |
| `relationships` | Typed directed/undirected edges between entities | PK `id`, IDX `(investigation_id, relationship_type)`, IDX `source_entity_id`, IDX `target_entity_id` |
| `events` | Chronological records supporting exact and uncertain dates | PK `id`, IDX `(investigation_id, start_timestamp)` |
| `hypotheses` | Structured investigative hypotheses & revision history | PK `id`, IDX `(investigation_id, status)` |
| `hypothesis_evidence` | Explicit supporting/contradicting links to evidence | PK `(hypothesis_id, evidence_id)` |
| `inconsistencies` | Explainable contradiction engine findings & review state | PK `id`, IDX `(investigation_id, status, severity)` |
| `audit_events` | Append-only audit trail of significant mutations | PK `id`, IDX `(investigation_id, created_at DESC)`, IDX `(actor_id, created_at DESC)` |
| `tags` | Normalized investigation-scoped and global tags | PK `id`, UNIQUE `(owner_id, investigation_id, normalized_name)` |
| `investigation_tags` | Many-to-many join between investigations and tags | PK `(investigation_id, tag_id)` |
| `evidence_tags` | Many-to-many join between evidence and tags | PK `(evidence_id, tag_id)` |
| `entity_tags` | Many-to-many join between entities and tags | PK `(entity_id, tag_id)` |
| `evidence_entities` | Relational links between evidence items and entities | PK `(evidence_id, entity_id)` |
| `evidence_events` | Relational links between evidence items and timeline events | PK `(evidence_id, event_id)` |

## Deletion & Referential Integrity Policies

1. **Investigation deletion**: Requires explicit user confirmation (`confirmTitle` match on the API boundary) and executes in a single SQL transaction. All child investigation data (`evidence`, `entities`, `relationships`, `events`, `hypotheses`, `inconsistencies`, `investigation_notes`, scoped `tags`) cascade cleanly via `ON DELETE CASCADE`, while `audit_events.investigation_id` uses `ON DELETE SET NULL` so an immutable audit record of the deletion remains in the global audit log.
2. **Evidence deletion (Phase 2+)**: `hypothesis_evidence.evidence_id` uses `ON DELETE RESTRICT` to prevent silently breaking documented hypothesis support; investigators must unlink or archive evidence deliberately.
3. **Immutable audit trail**: `audit_events` rows are never updated or deleted by application services.
4. **Demonstration isolation**: Demonstration investigations are explicitly flagged `is_demo = true`, allowing clean reset without touching user investigations.
