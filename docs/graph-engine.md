# OBSCURA — Evidence Relationship Graph Engine (Phase 3)

## 1. Architecture & Framework Independence

`@obscura/core/graph-engine` is implemented purely in TypeScript with zero React, DOM, Fastify, or Drizzle dependencies. It executes identically in:
- Browser main thread (fast interactive shortest-path & ego-neighborhood queries).
- Dedicated Web Worker (`apps/web/src/workers/graph-analysis.worker.ts`) for centrality, cycle detection, connected components, and Fruchterman-Reingold force-directed layouts.
- Node.js tests and analytical pipelines.

## 2. Core Data Structure (`InvestigationGraph`)

- **Structure**: Dual adjacency lists (`outgoingAdj`, `incomingAdj`, `undirectedAdj`) indexed by `Map<string, NeighborEntry[]>`, primary entity/edge hash maps (`nodesMap`, `edgesMap`), and secondary type indexes (`nodesByType`, `edgesByType`), with a monotonic `version` counter.
- **Directionality Semantics**:
  - `directed`: adds `u → v` to `outgoing` and `v ← u` to `incoming`.
  - `bidirectional` / `undirected`: adds both directions to `outgoing` and `incoming` while preserving canonical source/target metadata on the edge record.
- **Alternative Considered**: Adjacency matrix (`O(V^2)` memory) — rejected because investigative graphs are sparse (`E << V^2`), where adjacency lists deliver `O(V + E)` memory and fast `O(deg(v))` neighbor iteration.

## 3. Algorithms & Complexity Analysis

| Algorithm | Implementation | Time Complexity | Space Complexity | Notes & Limitations |
| --- | --- | --- | --- | --- |
| **Breadth-First Search (`bfs`)** | Head-index pointer queue (avoids `O(N)` `Array.shift()`) | `O(V + E)` | `O(V)` | Supports directed/undirected mode, `maxDepth`, node/edge type filters |
| **Depth-First Search (`dfs`)** | Iterative explicit stack | `O(V + E)` | `O(V)` | Stack-safe on deep linear chains without JS recursion overflow |
| **Shortest Path (`findShortestPath`)** | Unweighted BFS with parent/edge maps | `O(V + E)` | `O(V)` | Optimal hop count for unweighted graphs; weighted Dijkstra can be added later if numeric edge weights are introduced |
| **Multi-Hop Connections** | Bounded BFS + induced edge scan | `O(V + E)` | `O(V + E)` | Returns nodes grouped by hop ring (`1..k`) |
| **Connected Components** | Undirected BFS over unvisited vertices | `O(V + E)` | `O(V)` | Sorted descending by component size |
| **Degree Centrality** | Unique incident/in/out edge counts | `O(V + E)` | `O(V)` | Normalized by `V - 1`; handles parallel multi-edges cleanly |
| **Betweenness Centrality** | **Brandes' Algorithm** (exact unweighted) | `O(V · E)` | `O(V + E)` | Guarded by `maxNodes` (default `500`); larger graphs skip cleanly with an actionable subgraph notice |
| **Cycle Detection (`detectCycles`)** | Three-color DFS (`WHITE`/`GRAY`/`BLACK`) with canonical rotation deduplication | `O(V + E)` bounded | `O(V)` | Capped by `maxCycles` to stay responsive on dense cliques |
| **Subgraph Extraction** | Filter predicate / k-hop ego induction | `O(V + E)` | `O(V + E)` | Returns a fresh `InvestigationGraph` without mutating the source |
| **Force-Directed Layout** | Deterministic golden-angle seeded Fruchterman-Reingold | `O(I · (V^2 + E))` | `O(V)` | Respects `pinned` nodes; runs in Web Worker; Barnes-Hut quadtree approximation (`O(V log V)`) is planned if graphs exceed ~1,000 live nodes |

## 4. Visual & Epistemic Safeguards

- **Viewport Culling**: Graphs above 120 nodes dynamically cull SVG elements outside padded camera viewport bounds while panning/zooming via `d3-zoom`.
- **Parallel Edge Curvature**: Multiple relationships between the same pair of entities render on distinct quadratic Bezier arcs so no edge is hidden underneath another.
- **Epistemic Discipline**: Every edge carries `assessmentStatus`, `confidence`, and explicit `supportingEvidenceIds`. Visual proximity on the canvas is explicitly labeled as layout geometry rather than proof of real-world association.
