# OBSCURA REST API Reference

Base URL (local development): `http://127.0.0.1:3001/api/v1` (proxied from frontend `/api/*`).

## Authentication, Sessions & CSRF Contract

- **Session Cookie**: `HttpOnly`, `SameSite=Lax`, `Path=/` cookie (`obscura_session`) containing an opaque random token whose SHA-256 digest is stored in `sessions.token_hash`.
- **CSRF Header**: All state-changing authenticated requests (`POST`, `PATCH`, `PUT`, `DELETE`) MUST include `X-CSRF-Token` matching the current session's token returned by `/auth/login`, `/auth/register`, or `/auth/me`. Missing or mismatched tokens return `403 Forbidden`.
- **Validation**: Every request body, query string, and UUID path parameter is validated server-side using shared `@obscura/shared` Zod schemas. Invalid requests return `400 Bad Request` with:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human-readable primary error message",
    "details": {
      "fieldErrors": {
        "title": ["Title is required."]
      }
    }
  }
}
```

- **Authorization**: Every investigation-scoped endpoint verifies `investigation.owner_id === session.user.id`. Cross-user access attempts are rejected with `403 Forbidden` or `404 Not Found`.

---

## 1. Health & Telemetry

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/health` | Public | Live API & PostgreSQL (`pg` / `pglite`) health check, phase, and uptime. |
| `GET` | `/api/v1/dashboard` | Required | Real aggregated Command Center counts, active/recent cases, recent evidence, and recent audit events. |
| `GET` | `/api/v1/audit` | Required | Paginated, filterable append-only audit trail (`investigationId`, `actionType`, `search`, `page`, `pageSize`). |

## 2. Authentication & Session Management

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/v1/auth/register` | Public | Register investigator account (`scrypt` salted password hash) and start session. |
| `POST` | `/api/v1/auth/login` | Public | Authenticate with email/password and set session cookie. |
| `GET` | `/api/v1/auth/me` | Required | Retrieve current user identity, session metadata, and CSRF token. |
| `POST` | `/api/v1/auth/logout` | Required | Revoke current session and clear cookie. |
| `GET` | `/api/v1/auth/sessions` | Required | List active sessions for the signed-in investigator. |
| `DELETE` | `/api/v1/auth/sessions/:sessionId` | Required | Revoke a specific session ID immediately. |
| `POST` | `/api/v1/auth/change-password` | Required | Verify current password and rotate to a new salted `scrypt` hash. |

## 3. Investigations & Analyst Notes

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/v1/investigations` | Server-paginated, filterable (`status`, `category`, `priority`, `tag`, `search`) and sortable list of investigations. |
| `POST` | `/api/v1/investigations` | Create a new isolated investigation workspace. |
| `GET` | `/api/v1/investigations/:id` | Full investigation detail including epistemic notes, tags, record counts, and recent audit log. |
| `PATCH` | `/api/v1/investigations/:id` | Update investigation metadata, tags, status, priority, or progress. |
| `POST` | `/api/v1/investigations/:id/archive` | Archive an investigation (`archivedAt` recorded). |
| `POST` | `/api/v1/investigations/:id/reopen` | Reopen an archived investigation. |
| `POST` | `/api/v1/investigations/:id/duplicate` | Deep-clone investigation metadata, tags, and notes into a fresh isolated case. |
| `DELETE` | `/api/v1/investigations/:id` | Permanently delete an investigation (requires `{ confirmTitle }` matching exact title). |
| `POST` | `/api/v1/investigations/:id/notes` | Create a structured analyst note with explicit `epistemicLabel`. |
| `PATCH` | `/api/v1/investigations/:id/notes/:noteId` | Update analyst note title, content, or epistemic label. |
| `DELETE` | `/api/v1/investigations/:id/notes/:noteId` | Delete an analyst note. |

## 4. Evidence Repository & Integrity Verification

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/v1/evidence` | Cross-investigation paginated evidence search & filter. |
| `GET` | `/api/v1/investigations/:id/evidence` | Paginated evidence repository scoped to one investigation. |
| `POST` | `/api/v1/investigations/:id/evidence/upload` | Multipart file upload (`MAX_UPLOAD_BYTES` enforced), magic-byte MIME verification, SHA-256 verification against optional `clientSha256`, immutable UUID blob storage, and modular extraction pipeline. |
| `POST` | `/api/v1/investigations/:id/evidence/manual` | Log a manual record, web reference, or witness statement without a binary upload. |
| `GET` | `/api/v1/investigations/:id/evidence/:evidenceId` | Detailed evidence inspection including extracted contents, versions, duplicate SHA-256 matches, linked entities/events, and audit history. |
| `PATCH` | `/api/v1/investigations/:id/evidence/:evidenceId` | Update editable metadata/annotations without mutating original uploaded bytes. |
| `POST` | `/api/v1/investigations/:id/evidence/:evidenceId/verify` | Re-hash stored file on disk and verify byte-level match against recorded SHA-256 digest. |
| `POST` | `/api/v1/investigations/:id/evidence/:evidenceId/reprocess` | Re-run modular text/metadata extractors on preserved original bytes. |
| `GET` | `/api/v1/investigations/:id/evidence/:evidenceId/file` | Download original file safely (`Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox`). |
| `DELETE` | `/api/v1/investigations/:id/evidence/:evidenceId` | Delete evidence record (`409 Conflict` if still cited by an active hypothesis). |
| `GET` | `/api/v1/investigations/:id/link-targets` | List linkable entities and events inside the investigation. |
| `POST` / `DELETE` | `/api/v1/investigations/:id/evidence/:evidenceId/entities[/:entityId]` | Link or unlink an entity to an evidence item. |
| `POST` / `DELETE` | `/api/v1/investigations/:id/evidence/:evidenceId/events[/:eventId]` | Link or unlink a timeline event to an evidence item. |

## 5. Entities & Relationship Graph

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/v1/entities` | Cross-investigation entity explorer with pagination and filters. |
| `GET` / `POST` | `/api/v1/investigations/:id/entities` | List or create typed investigative entities (`person`, `organization`, `location`, `vehicle`, `device`, `account`, `claim`, etc.). |
| `GET` / `PATCH` / `DELETE` | `/api/v1/investigations/:id/entities/:entityId` | Inspect, edit, or delete an entity. |
| `GET` | `/api/v1/investigations/:id/graph` | Return complete investigation graph snapshot (nodes, typed edges, supporting evidence refs). |
| `PUT` | `/api/v1/investigations/:id/graph/layout` | Persist investigator-arranged node `(x, y)` coordinates and pin flags. |
| `POST` | `/api/v1/investigations/:id/relationships` | Create a typed, directional/bidirectional relationship backed by supporting evidence IDs. |
| `PATCH` / `DELETE` | `/api/v1/investigations/:id/relationships/:relationshipId` | Update or remove a relationship edge. |

## 6. Timeline Reconstruction

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/v1/events` | Cross-investigation paginated timeline events. |
| `GET` | `/api/v1/investigations/:id/timeline` | Full investigation timeline payload (events + available entity/evidence references for client-side reconstruction & filtering). |
| `GET` / `POST` | `/api/v1/investigations/:id/events` | List or create timeline events with explicit IANA timezone (or `UNSPECIFIED`) and precision metadata. |
| `GET` / `PATCH` / `DELETE` | `/api/v1/investigations/:id/events/:eventId` | Inspect, update, or remove a timeline event. |

## 7. Global Search & Contradiction Analysis

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/v1/search` | BM25F inverted-index search across investigations, evidence + extracted text, entities, relationships, timeline events, hypotheses, and notes (`q`, `investigationId`, `recordType`, `entityType`, `fuzzy`, `limit`). Supports exact `"phrases"` and `-excluded` terms. |
| `GET` | `/api/v1/search/suggest` | Prefix autocomplete suggestions ranked by document frequency (`prefix`, `limit`). |
| `GET` | `/api/v1/inconsistencies` | Cross-investigation inconsistency triage queue (`status`, `severity`, `investigationId`). |
| `GET` | `/api/v1/investigations/:id/analysis` | Retrieve current inconsistencies, built-in rule descriptors, and investigator-defined custom rules. |
| `POST` | `/api/v1/investigations/:id/analysis/run` | Execute all 7 deterministic built-in rules plus enabled custom rules while preserving prior human triage verdicts by fingerprint. |
| `PATCH` | `/api/v1/investigations/:id/inconsistencies/:inconsistencyId` | Update analyst triage status (`confirmed`, `dismissed_false_positive`, `unresolved`), resolution notes, and linked evidence. |
| `POST` / `PATCH` / `DELETE` | `/api/v1/investigations/:id/rules[/:ruleId]` | Create, toggle/edit, or delete declarative custom rules (zero arbitrary code execution). |

## 8. Hypotheses & Competing Matrix (ACH)

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/v1/hypotheses` | Cross-investigation hypotheses overview (`status`, `investigationId`). |
| `GET` / `POST` | `/api/v1/investigations/:id/hypotheses` | List or formulate structured hypotheses (assumptions, unresolved questions, epistemic category, revision history). |
| `GET` / `PATCH` / `DELETE` | `/api/v1/investigations/:id/hypotheses/:hypothesisId` | Retrieve, revise (automatically appends a monotonic revision snapshot), or delete a hypothesis. |
| `PUT` | `/api/v1/investigations/:id/hypotheses/:hypothesisId/evidence` | Attach or update an evidence evaluation stance (`supports`, `contradicts`, `contextual`) with rationale notes. |
| `DELETE` | `/api/v1/investigations/:id/hypotheses/:hypothesisId/evidence/:evidenceId` | Remove an evidence evaluation link from a hypothesis. |

## 9. Reports, Verified Backups & Demonstration Mode

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/v1/investigations/:id/report` | Live structured 10-section dossier JSON preview with `[EV-###]` citations and epistemic separation. |
| `GET` | `/api/v1/investigations/:id/report/json` | Download complete structured JSON dossier (`Content-Disposition: attachment`, logged to audit trail). |
| `GET` | `/api/v1/investigations/:id/report/pdf` | Generate and download multi-page A4 PDF 1.4 binary dossier (`application/pdf`). Accepts optional section boolean query flags (`includeEvidenceInventory`, `includeEntities`, `includeRelationships`, `includeTimeline`, `includeInconsistencies`, `includeHypotheses`, `includeAnalystNotes`, `includeAuditSummary`). |
| `GET` | `/api/v1/investigations/:id/backup` | Export complete canonical sorted-key JSON backup archive sealed with a SHA-256 payload checksum. |
| `POST` | `/api/v1/investigations/restore` | Verify backup archive SHA-256 integrity (timing-safe comparison; rejects tampering with `400`) and transactionally restore into a newly isolated investigation with remapped UUIDs. |
| `POST` | `/api/v1/demo/seed` | Idempotently seed the isolated fictional demonstration case (*Operation Glass Harbor*, `isDemo: true`). |
| `POST` | `/api/v1/demo/reset` | Delete ONLY `isDemo: true` records for the current user and re-seed a clean copy, leaving real user investigations untouched. |
