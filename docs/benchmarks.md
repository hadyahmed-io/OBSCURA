# OBSCURA Performance Benchmarks & Optimization Report

This document records real, reproducible performance measurements for OBSCURA's custom TypeScript core engines and frontend bundle optimizations. Every benchmark below is executed directly against compiled production JavaScript via `pnpm bench` ([run-benchmarks.ts](../packages/core/src/benchmarks/run-benchmarks.ts)).

## 1. Benchmark Environment

| Property | Measured Runtime |
| --- | --- |
| Node.js | `v24.16.0` |
| Platform / Arch | `win32` / `x64` |
| Compiler Output | TypeScript 5.8 (`ES2022`, strict mode) |
| PRNG Seed | Deterministic `xorshift32` (reproducible datasets across runs) |

Run locally at any time:

```bash
pnpm bench
```

---

## 2. Core Algorithmic Engine Measurements

All timings below were recorded directly from `pnpm bench` after Phase 8 profiling and optimization:

| Engine | Operation | Dataset | Time (ms) | Throughput / Output | Heap Delta | Algorithmic Notes |
| --- | --- | --- | ---: | --- | ---: | --- |
| **graph-engine** | Index graph (adjacency maps) | 1,000 nodes / 3,500 edges | `16.78 ms` | `208,572 edges/s` | `+2.73 MiB` | $O(V + E)$ dual directed/undirected `Map` index |
| **graph-engine** | BFS full traversal (median of 15) | 1,000 nodes / 3,500 edges | `0.92 ms` | `1,086,957 nodes/s` | `0.00 MiB` | $O(1)$ index-pointer queue, zero `Array.shift()` |
| **graph-engine** | Shortest path discovery (median of 15) | 1,000 nodes / 3,500 edges | `0.29 ms` | `3,448 queries/s` | `0.00 MiB` | Unweighted BFS with predecessor reconstruction |
| **graph-engine** | Connected components | 1,000 nodes / 3,500 edges | `6.59 ms` | `1 component` | `+1.15 MiB` | $O(V + E)$ iterative scan |
| **graph-engine** | Degree centrality | 1,000 nodes / 3,500 edges | `21.06 ms` | `1,000 ranked nodes` | `+1.38 MiB` | $O(V \log V)$ sort over $O(1)$ degree counts |
| **graph-engine** | Brandes betweenness centrality (exact) | 300 nodes / 950 edges | `171.16 ms` | `1,753 sources/s` | `+4.50 MiB` | $O(V \cdot E)$ exact Brandes; safety cap (`maxNodes`) protects huge graphs |
| **graph-engine** | Directed cycle detection (cap 40) | 1,000 nodes / 3,500 edges | `0.87 ms` | `40 cycles found` | `+0.08 MiB` | 3-color DFS with early termination cap |
| **graph-engine** | Induced subgraph extraction | 1,000 → 429 filtered nodes | `2.09 ms` | `429 nodes / 609 edges` | `+0.73 MiB` | Immutable filtered graph copy |
| **graph-engine** | Force-directed layout (60 iterations) | 300 nodes / 950 edges | `51.10 ms` | `300 positioned nodes` | `+0.44 MiB` | Fruchterman-Reingold (executed in Web Worker in browser) |
| **search-engine** | Build positional BM25F inverted index | 2,000 multi-field docs | `104.07 ms` | `19,218 docs/s` | `+19.52 MiB` | `2,196` unique vocabulary terms |
| **search-engine** | BM25F multi-term query (median of 25) | 2,000 documents | `6.25 ms` | `160 queries/s` | `0.00 MiB` | Field-weighted BM25F + highlight snippet spans |
| **search-engine** | Exact positional phrase query (median of 25) | 2,000 documents | `1.44 ms` | `694 queries/s` | `0.00 MiB` | Consecutive token position intersection |
| **search-engine** | Fuzzy Damerau-Levenshtein query (median of 25) | 2,000 documents | `3.88 ms` | `258 queries/s` | `0.00 MiB` | Bounded edit distance $\le 2$ with length bucket pre-filtering |
| **search-engine** | Incremental document upsert (median of 50) | 2,000-doc live index | `0.02 ms` | `50,000 upserts/s` | `0.00 MiB` | In-place posting cleanup without full rebuild |
| **search-engine** | Prefix autocomplete `suggest()` (median of 50) | 2,203 terms | `0.69 ms` | `1,449 calls/s` | `0.00 MiB` | Document-frequency ranked suggestions |
| **timeline-engine** | Full reconstruction + anomaly sweep | 1,500 multi-TZ events | `37.85 ms` | `39,630 events/s` | `-17.39 MiB`* | 5 timezones incl. `UNSPECIFIED`; `3,985` overlaps, `257` anomalies, `4` lanes |
| **contradiction-engine** | Adversarial stress scan (7 built-in + 1 custom) | 150 entities / 300 events / 250 evidence / 300 edges | `379.70 ms` | `20,861 findings` | `+52.04 MiB` | Worst-case high-similarity synthetic stress dataset |
| **evidence-engine** | `IncrementalSha256` chunked stream (64 KiB) | 10 MiB binary buffer | `87.71 ms` | `114.0 MiB/s` | `+0.73 MiB` | Pure TypeScript FIPS 180-4, $O(1)$ working memory |
| **report-engine** | Dossier assembly + PDF 1.4 binary writer | 100 evidence / 60 entities / 140 edges / 80 events | `44.81 ms` | `40 pages` (`359.9 KiB`) | `+19.01 MiB` | `17.0 ms` assembly + `27.8 ms` custom PDF binary writer |

*\*Negative heap delta indicates V8 minor/major GC reclaimed short-lived objects from preceding benchmark stages during execution.*

---

## 3. Profiling Bottleneck Discovery & Verified Optimization (Before vs. After)

Initial Phase 8 benchmarking identified a severe CPU bottleneck in timezone validation and formatting: every call to `isValidIanaTimeZone()`, `getTimeZoneOffsetMs()`, `formatTemporalDisplay()`, and `formatDayKeyInTimeZone()` instantiated fresh `Intl.DateTimeFormat` instances inside hot loops (thousands of allocations during 1,500-event timeline sweeps and pairwise event-date comparisons).

### Optimizations Applied

1. **Bounded `Intl.DateTimeFormat` & Timezone Validity Caching** ([timezone.ts](../packages/core/src/timeline-engine/timezone.ts)): Cached validated IANA zone checks and `Intl.DateTimeFormat` formatters per `(variant, timeZone)` with bounded map sizes.
2. **$O(N)$ Precomputation of Formatted Anchors** ([built-in-rules.ts](../packages/core/src/contradiction-engine/built-in-rules.ts)): Precomputed formatted temporal labels once per event before pairwise event-date comparison rather than inside the inner loop.

### Measured Speedup (Identical Datasets & Hardware)

| Benchmark | Before Optimization | After Optimization | Speedup |
| --- | ---: | ---: | ---: |
| `timeline-engine` (1,500 multi-TZ events) | `306.06 ms` | `37.85 ms` | **8.1× faster** |
| `contradiction-engine` (300-event stress scan) | `9,489.50 ms` | `379.70 ms` | **25.0× faster** |
| `report-engine` (100-evidence dossier + 40-page PDF) | `84.22 ms` | `44.81 ms` | **1.9× faster** |

---

## 4. Frontend Bundle & Rendering Optimizations

1. **Route-Level Code Splitting (`React.lazy` + `Suspense`) & Vite `manualChunks`**:
   - **Before Phase 8**: Single monolithic `index.js` bundle of **`806.41 kB`** (`225.40 kB` gzip), triggering Vite's `> 500 kB` chunk warning.
   - **After Phase 8** ([vite.config.ts](../apps/web/vite.config.ts), [App.tsx](../apps/web/src/App.tsx)):
     - Core application entry chunk (`index.js`): **`61.85 kB`** (`18.54 kB` gzip) — **92.3% smaller initial shell payload**.
     - Cacheable vendor chunks: `vendor-react` (`263.63 kB` / `83.70 kB` gzip), `vendor-state` (`54.71 kB`), `vendor-d3` (`52.18 kB`, loaded only on Graph views), `vendor-icons` (`30.06 kB`), `obscura-core` (`51.00 kB`).
     - Lazy route views: `1.05 kB`–`44.16 kB` each, fetched on demand.
     - **Zero Vite chunk-size warnings.**
2. **Windowed Virtual List (`VirtualList`)**:
   - Implemented zero-dependency `VirtualList` ([VirtualList.tsx](../packages/ui/src/components/VirtualList.tsx)) with ResizeObserver height tracking and pure `computeVirtualWindow()` arithmetic.
   - Unit-verified (`VirtualList.test.tsx`) to render `< 20` DOM list nodes for a 2,000-row dataset ($O(\text{viewportHeight} / \text{itemHeight})$ DOM footprint).
3. **Off-Main-Thread Web Workers**:
   - Chunked client-side SHA-256 hashing (`evidence-hash.worker.ts`) and force-directed graph layout / structural analytics (`graph-analysis.worker.ts`) execute in dedicated Web Workers with cancellation and progress reporting.
