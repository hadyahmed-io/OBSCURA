# OBSCURA — Contradiction & Inconsistency Detection Engine (`@obscura/core/contradiction-engine`)

## 1. Epistemic Design Principle

The contradiction engine **never claims to establish truth** and never turns an automated discrepancy into an accusation. Its purpose is to deterministically surface records that conflict under explicit rules, show exactly *which* records and fields differ, cite supporting evidence, warn of likely false positives, and preserve human investigator triage decisions in the audit log.

---

## 2. Architecture

Implemented in pure TypeScript under `packages/core/src/contradiction-engine/` with zero framework or database dependencies:

- `types.ts`: Normalized input snapshot contract and `DetectedInconsistencyCandidate` output model.
- `built-in-rules.ts`: 7 deterministic built-in detection rules + stable `buildInconsistencyFingerprint()`.
- `custom-rules.ts`: Safe declarative custom rule evaluator (zero arbitrary JS execution).
- `engine.ts`: `runContradictionAnalysis()` orchestrator with fingerprint deduplication and deterministic severity ordering.

---

## 3. Built-In Deterministic Rules

| Rule ID | Category | Default Severity | Detection Logic |
|---|---|---|---|
| `rule.temporal.impossible_location` | `temporal_consistency` | `high` | Runs `reconstructTimeline()` sweep-line analysis and flags when one entity is linked to overlapping events in distinct physical locations. |
| `rule.temporal.chronology_constraint` | `temporal_consistency` | `high` | Detects events with `endTimestamp < startTimestamp` and explicit `OCCURRED_BEFORE` constraints violated by anchored timestamps. |
| `rule.date.event_conflict` | `date_conflict` | `medium` / `high` | Compares same-category event pairs with high contextual similarity (Jaro-Winkler $\ge 0.84$, Jaccard $\ge 0.65$, or shared entity + location) whose uncertainty windows are disjoint and $\ge 12\text{h}$ apart. |
| `rule.entity.attribute_conflict` | `attribute_conflict` | `high` | Compares structured attributes across same-type entities sharing a normalized name/alias (or Jaro-Winkler $\ge 0.88$) and flags incompatible values side-by-side. |
| `rule.entity.identity_similarity` | `similarity_match` | `low` / `medium` | Detects probable duplicate or split-identity entity records via shared aliases, Jaro-Winkler $\ge 0.87$, or Damerau-Levenshtein $\le 2$, while filtering pure numeric-suffix false positives (e.g., `"Berth 4"` vs `"Berth 5"`). |
| `rule.evidence.duplicate_hash` | `duplicate_record` | `low` / `medium` | Groups file-backed evidence by identical SHA-256 digest and elevates severity when recorded source, filename, or category differs. Explicitly notes hash equality proves identical bytes, not origin. |
| `rule.relationship.semantic_conflict` | `relationship_conflict` | `medium` / `high` | Detects opposing `SUPPORTS` + `CONTRADICTS` links, mutually reversed `OCCURRED_BEFORE` 2-cycles, and parallel `confirmed` vs `disputed` edges between the same entity pair. |

---

## 4. Investigator-Defined Custom Rules (Safe Declarative Templates)

To prevent untrusted script execution (Section 9 security boundary), investigator-defined custom rules are persisted in PostgreSQL (`analysis_rules`) using four structured, Zod-validated declarative templates:

1. `entity_attribute_conflict`: Flag entities sharing `matchAttribute` whose `compareAttribute` values conflict.
2. `entity_missing_attribute`: Flag entities of a selected type missing a required attribute key.
3. `event_date_window_conflict`: Flag events outside `[minDate, maxDate]` or lacking supporting evidence citations.
4. `keyword_cooccurrence_conflict`: Flag pairs of evidence/events/notes mentioning a subject keyword alongside opposing claim terms (`termA` vs `termB`). Whole words are compared, so "sealed" is not found inside "unsealed".

---

## 5. Idempotent Persistence & Triage Preservation

Every finding computes a deterministic fingerprint:

```text
<ruleId>::<sortedRecordIds joined by '|'>::<normalizedDiscriminator>
```

When `POST /api/v1/investigations/:id/analysis/run` executes inside a PostgreSQL transaction:
- Existing findings matching an active fingerprint are updated in place while **preserving** any investigator `confirmed` / `dismissed` review status, `review_notes`, `reviewed_by`, `reviewed_at`, and investigator-linked evidence IDs.
- New fingerprints are inserted as `unresolved`.
- Stale `unresolved` findings whose underlying conflict was resolved are removed automatically; previously reviewed findings remain preserved for auditability.
- Every execution (`analysis.executed`), triage edit (`inconsistency.reviewed`), and custom rule change (`rule.created` / `rule.updated` / `rule.deleted`) is recorded in `audit_events`.

---

## 6. Complexity & Known Limitations

- **Complexity**:
  - Temporal sweep-line & hash grouping: $O(N \log N)$ and $O(M)$.
  - Pairwise entity/event similarity comparison: $O(E^2)$ / $O(T^2)$ within a single investigation (fast for hundreds to a few thousand records per case).
- **Limitations**:
  - Lexical similarity rules can still flag legitimate homonyms or recurring events; every finding surfaces explicit false-positive guidance and requires investigator triage.
  - Pairwise rules assume investigation-scoped entity/event counts under ~5,000 records; larger corpora would benefit from blocking keys or LSH pre-bucketing.
