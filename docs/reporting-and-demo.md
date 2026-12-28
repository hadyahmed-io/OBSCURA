# OBSCURA — Investigation Reports, Verified Backup/Restore & Fictional Demonstration Mode

## 1. Structured Report Generation (`@obscura/core/report-engine`)

OBSCURA assembles comprehensive forensic intelligence dossiers directly from persisted PostgreSQL records and live core engine analytics (`graph-engine`, `timeline-engine`, `contradiction-engine`, `hypothesis-engine`):

- **Traceable Evidence Lineage**: Every evidence item is assigned a deterministic `[EV-###]` citation code mapped across entity attributes, graph relationships, timeline events, inconsistency findings, and competing hypothesis evaluations.
- **Strict Epistemic Segregation**: Reports explicitly partition content into:
  1. `sourcedRecords` (evidence inventory, entities, typed relationships, reconstructed timeline)
  2. `analyticalFindings` (graph structural centrality, deterministic discrepancies with false-positive guidance)
  3. `analystInterpretations` (competing hypotheses + ACH diagnosticity summary, analyst notes grouped by epistemic classification)
  4. `unresolvedQuestions` (aggregated open questions across hypotheses, untriaged flags, and unanchored events)
  5. `methodologyAndLimitations` (transparent algorithmic and epistemic boundaries)
- **Custom Multi-Page PDF 1.4 Writer (`pdf-writer.ts`)**:
  - Zero-dependency, standards-compliant PDF 1.4 binary generator producing A4 dossiers with standard Type1 fonts (`Helvetica`, `Helvetica-Bold`, `Courier`), automatic line wrapping, running headers/footers (`Page X of Y`), a "Made-up example" notice when `isDemo === true`, a notice when text in the case cannot be drawn with these fonts, and byte-accurate `xref` cross-reference tables.
- **Print**: the report page prints as a document in any script the browser can show. The words for stored values come from `packages/shared/src/utilities/labels.ts`, so screen, print and PDF always agree.
- **Structured JSON Export (`GET /api/v1/investigations/:id/report/json`)**: Exports the complete versioned (`1.0.0`) machine-readable JSON document and records a `report.generated` audit entry.

---

## 2. Checksummed Investigation Backup & Restore

- **Export (`GET /api/v1/investigations/:id/backup`)**: Produces a self-contained `.json` archive (`format: "obscura.investigation.backup"`, `version: 1`) containing investigation metadata, tags, analyst notes, evidence metadata + extracted text, entities, relationships, timeline events, custom contradiction rules, hypotheses + evidence links, and decisions about conflicts (`reviews`), sealed with a `checksumSha256` computed over recursively key-sorted canonical JSON.
- **Restore (`POST /api/v1/investigations/restore`)**:
  - Re-computes the canonical SHA-256 digest and verifies it with `crypto.timingSafeEqual` before mutating the database; tampered or corrupted archives are rejected with `400 Bad Request`.
  - Runs transactionally with fresh UUID remapping across all entities, evidence, events, relationships, and hypotheses so restored cases remain strictly isolated inside the authenticated investigator's account.
  - Conflicts are detected again after restoring. A decision is put back when exactly one conflict has the same rule and the same records; if equal names make that ambiguous, the conflict is left unsettled.
  - Original evidence files are not part of a backup. Restored evidence keeps its text and checksum but reports that it has no file.

---

## 3. Isolated Fictional Demonstration Mode & 8-Step Guided Tour

- **Scenario**: *Operation Glass Harbor — MV Albatross Cold-Chain Diversion (Fictional Demo)* (`is_demo = true`).
- **Scope**: 100% fictional dataset containing **22 evidence items**, **14 interconnected entities**, **18 typed relationships**, **16 multi-timezone timeline events**, **3 competing hypotheses** with diagnostic ACH evidence links, **4 epistemically classified notes**, **1 custom contradiction rule**, and **multiple automatically detected discrepancies** (impossible concurrent location overlap, conflicting arrival dates, conflicting passport attributes, split-identity similarity, duplicate SHA-256 digest with differing provenance, opposing relationship assertions, and custom seal-status conflict).
- **Isolation & Reset**: `POST /api/v1/demo/reset` removes ONLY `is_demo = true` investigations owned by the authenticated user and re-seeds the original fictional scenario without ever touching real user investigations.
- **Guided Interactive Tour**: An 8-step interactive overlay walking users sequentially through: (1) Demo Workspace, (2) Evidence Inspector, (3) Entity Explorer, (4) Relationship Graph, (5) Multi-Timezone Timeline, (6) Contradiction Review, (7) ACH Competing Hypotheses Matrix, and (8) PDF/JSON Report Export.
