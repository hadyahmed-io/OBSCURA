# OBSCURA — Investigation Search Engine (`@obscura/core/search-engine`)

## 1. Problem Being Solved

Digital investigations accumulate heterogeneous records: uploaded document text, entity names and aliases, structured attributes, timeline events, typed relationships, analyst notes, and investigation metadata. Scanning every database row linearly with `ILIKE` on every query fails to rank relevance, cannot enforce exact positional phrases, cannot recover from investigator typos, and degrades linearly with corpus growth.

OBSCURA implements a custom, dependency-free, application-level **Positional Field-Weighted Inverted Search Index (`InvertedSearchIndex`)** in `packages/core/src/search-engine/`, independent of React, Fastify, and PostgreSQL.

---

## 2. Data Structures

| Structure | Type | Role |
|---|---|---|
| `docs` | `Map<docId, StoredDocument<TMeta>>` | Stores raw fields, per-field logical token counts, unique indexed terms (for $O(|U_d|)$ removal), and caller metadata |
| `postings` | `Map<term, Map<docId, Map<fieldName, number[]>>>` | Positional inverted index mapping normalized terms to sorted token positions per document and field |
| `vocabByLength` | `Map<length, Set<term>>` | Length-bucketed vocabulary so bounded Damerau-Levenshtein fuzzy lookup inspects only terms within $[|q|-k, |q|+k]$ |
| `fieldTotalLength` / `fieldDocCount` | `Map<fieldName, number>` | Incrementally maintained totals enabling $O(1)$ average field length ($\text{avgdl}_f$) lookup |

---

## 3. Algorithms & Scoring

### 3.1 Tokenization & Query Parsing (`tokenizer.ts`)
- Applies Unicode `NFKD` normalization, strips combining diacritics (`[\u0300-\u036f]`), and folds to lowercase.
- Preserves exact character start/end offsets on raw text so snippet highlights map 1:1 back to original casing without `dangerouslySetInnerHTML`.
- Compound identifiers containing `-` or `_` (e.g., `port-manifest_2026`) emit both the full identifier and its constituent sub-tokens at the same logical position so both exact identifier queries and sub-term queries match while preserving phrase adjacency.
- Query parser extracts:
  - Quoted phrases (`"berth 4 terminal"`)
  - Excluded terms (`-draft`)
  - Plain keywords (`viktor manifest`)

### 3.2 Field-Weighted BM25F Relevance Scoring (`inverted-index.ts`)
For each matching term $t$ in document $d$:

$$\text{IDF}(t) = \ln\left(1 + \frac{N - \text{df}(t) + 0.5}{\text{df}(t) + 0.5}\right)$$

$$\text{TF}_{\text{weighted}}(t, d) = \sum_{f} w_f \cdot \frac{\text{tf}(t, d, f)}{(1 - b) + b \cdot \frac{|d_f|}{\text{avgdl}_f}}$$

$$\text{BM25F}(t, d) = \text{IDF}(t) \cdot \frac{\text{TF}_{\text{weighted}}(t, d) \cdot (k_1 + 1)}{\text{TF}_{\text{weighted}}(t, d) + k_1}$$

Default parameters: $k_1 = 1.5$, $b = 0.75$. Field weights prioritize `title` / `name` (`3.2`), `aliases` (`2.6`), and `tags` (`2.2`) above `description` (`1.4`) and body `extractedText` (`1.1`).

### 3.3 Positional Phrase Verification
Quoted phrases intersect posting lists of constituent tokens and verify adjacent positions $p, p+1, \dots, p+k-1$ within the same field. Phrase matches earn a `2.2x` precision multiplier and act as conjunctive constraints.

### 3.4 Bounded Damerau-Levenshtein Fuzzy Matching (`fuzzy.ts`)
- Optimal String Alignment (OSA) supporting insertion, deletion, substitution, and adjacent character transposition (cost 1 each) with row-minimum early exit.
- Edit budget: `0` for terms $< 4$ chars, `1` for $4\text{–}6$ chars, `2` for $\ge 7$ chars.
- Discounted by `0.65x` (distance 1) and `0.45x` (distance 2) so exact matches always outrank fuzzy recoveries.

---

## 4. Complexity Analysis

| Operation | Time Complexity | Space Complexity |
|---|---|---|
| `upsertDocument(doc)` | $O(L_d)$ where $L_d$ is token count in `doc` | $O(L_d)$ |
| `removeDocument(id)` | $O(U_d + F_d)$ where $U_d$ is unique terms in `doc` | $O(1)$ auxiliary |
| Exact keyword query | $O(\sum_{t \in Q} \text{df}(t))$ | $O(|R|)$ candidate docs |
| Phrase query of length $m$ | $O(\text{df}(t_0) \cdot m \cdot \bar{p})$ | $O(|R|)$ |
| Fuzzy expansion (per term) | $O(|V_{\text{band}}| \cdot |q| \cdot k)$ | $O(|q|)$ rolling rows |
| `suggest(prefix, limit)` | $O(|V|)$ prefix scan + $O(K \log K)$ sort | $O(K)$ |

---

## 5. Backend Integration (`apps/api/src/services/search-service.ts`)

`SearchService` maintains a per-investigator `InvertedSearchIndex` cache validated against a lightweight aggregate watermark (`COUNT(*)` and `MAX(updated_at)` across owned tables). Repeated searches and live prefix suggestions (`/api/v1/search`, `/api/v1/search/suggest`) execute directly against the warm inverted index while strictly isolating records by `ownerId`.

## 6. Alternatives & Known Limitations

- **Alternatives**: PostgreSQL `tsvector` / `pg_trgm` or dedicated engines (Meilisearch, OpenSearch). Keeping a pure TypeScript inverted index preserves full algorithmic transparency, deterministic unit testing, zero external infrastructure, and identical execution in browser Web Workers.
- **Limitations**:
  - Current stemming is diacritic/case normalization + prefix expansion rather than language-specific morphological stemming (e.g., Porter/Snowball).
  - Extracted evidence text indexed per document is capped at 60,000 characters to bound in-memory posting footprint.
  - For multi-node horizontal deployments with millions of documents, backing the `SearchService` abstraction with an external distributed index is recommended.
