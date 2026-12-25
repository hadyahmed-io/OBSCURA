# OBSCURA — Hypothesis Management & Competing Hypotheses Engine (`@obscura/core/hypothesis-engine`)

## 1. Epistemic Design Principle

Investigative hypotheses in OBSCURA are structured analytical objects rather than free-form notes. Every hypothesis explicitly declares:
- Its **epistemic classification** (`verified`, `source_reported`, `observation`, `assumption`, `inference`, or `hypothesis`).
- Explicit **assumptions** that must hold for the explanation to remain valid.
- Explicit **unresolved questions** requiring investigative follow-up.
- **Supporting, contradicting, and contextual evidence citations** stored relationally in `hypothesis_evidence` (`ON DELETE RESTRICT` on `evidence_id` to prevent silent loss of cited evidence).
- An append-only **revision history** recording every state mutation and evidence re-evaluation with changed fields and actor attribution.

OBSCURA strictly refuses to manufacture arbitrary confidence percentages or imply statistical certainty where no justified statistical model exists.

---

## 2. Algorithms & Data Structures

### 2.1 Structural Diagnostic & Epistemic Hygiene (`evaluateHypothesisStructure`)
Computes transparent counts (`supportingCount`, `contradictingCount`, `contextualCount`, `assumptionCount`, `unresolvedQuestionCount`), classifies qualitative balance (`untested`, `corroborated_uncontested`, `contested`, `challenged_only`, `contextual_only`), and emits deterministic epistemic hygiene warnings:
- `supported_without_evidence`: Status marked `supported` with zero supporting citations.
- `supported_with_contradictions`: Status marked `supported` while contradicting evidence remains linked.
- `contradictions_unaddressed`: Contradicting evidence exists while `investigatorAssessment` is empty.
- `single_hypothesis_bias`: Only one active hypothesis exists in the case (confirmation-bias safeguard).
- `non_hypothesis_epistemic_label`: Epistemic category set to `verified` on an active hypothesis.

### 2.2 Analysis of Competing Hypotheses Matrix (`buildHypothesisComparisonMatrix`)
Implements a deterministic structural comparison grid inspired by Richard Heuer's **Analysis of Competing Hypotheses (ACH)**:
- **Columns**: Selected competing hypotheses with their structural diagnostics.
- **Rows**: Distinct evidence items mapped across the compared hypotheses.
- **Structural Diagnosticity Classification**:
  - `diagnostic`: Evidence supports at least one compared hypothesis while contradicting at least one competing alternative (highest discriminative value).
  - `partial_coverage`: Evaluated against multiple compared hypotheses without opposing stances yet.
  - `shared_contradicting`: Contradicts every compared hypothesis (signals need for a new alternative explanation).
  - `shared_consistent`: Supports all compared hypotheses equally (consistent background fact, low discriminative value).
  - `single_hypothesis`: Only evaluated against one hypothesis so far.
- Rows are sorted deterministically so `diagnostic` evidence always surfaces at the top.

### 2.3 Complexity Analysis
- `evaluateHypothesisStructure`: $O(|L_h|)$ time, $O(1)$ space.
- `buildHypothesisComparisonMatrix`: $O(\sum_h |L_h| + R \log R + R \cdot H)$ time, $O(R \cdot H)$ space, where $H$ is compared hypotheses and $R$ is distinct mapped evidence records.

---

## 3. Audit Provenance & Persistent Undo/Redo

- Every hypothesis creation, edit, deletion, and evidence stance link/unlink is persisted transactionally alongside an append-only `audit_events` row (`hypothesis.*`) clearly badged as `ANALYST INTERPRETATION` (distinct from `SOURCE / EVIDENCE` mutations).
- Supported analyst edits (hypothesis updates, evidence stance links/unlinks, discrepancy triage reviews, and analyst note edits) register persistent reversible commands on the client command stack (`Ctrl+Z` / `Ctrl+Shift+Z`), re-executing real API updates and logging each revert/reapply in the audit trail.
