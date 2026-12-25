import { InvestigationGraph } from './graph.js';
import type {
  BetweennessCentralityEntry,
  BetweennessCentralityResult,
  ConnectedComponent,
  CycleResult,
  DegreeCentralityEntry,
  GraphAnalyticsSummary,
  GraphFilterOptions,
  MultiHopResult,
  ShortestPathResult,
  TraversalOptions,
  TraversalResult,
} from './types.js';

function allowsEdge(
  graph: InvestigationGraph,
  neighborId: string,
  edgeType: string,
  options: TraversalOptions,
): boolean {
  if (options.allowedEdgeTypes && !options.allowedEdgeTypes.has(edgeType as any)) {
    return false;
  }
  if (options.allowedNodeTypes) {
    const node = graph.getNode(neighborId);
    if (!node || !options.allowedNodeTypes.has(node.entityType)) {
      return false;
    }
  }
  return true;
}

/**
 * Breadth-First Search using an O(1) index-pointer queue.
 * Complexity: O(V + E) time, O(V) space.
 */
export function bfs(
  graph: InvestigationGraph,
  startNodeId: string,
  options: TraversalOptions = {},
): TraversalResult {
  if (!graph.hasNode(startNodeId)) {
    return {
      startNodeId,
      visitedOrder: [],
      depths: {},
      parents: {},
      traversedEdgeIds: [],
    };
  }

  const directed = options.directed ?? false;
  const maxDepth = options.maxDepth ?? Number.POSITIVE_INFINITY;

  const visited = new Set<string>([startNodeId]);
  const visitedOrder: string[] = [];
  const depths: Record<string, number> = { [startNodeId]: 0 };
  const parents: Record<string, string | null> = { [startNodeId]: null };
  const traversedEdgeIds: string[] = [];

  const queue: string[] = [startNodeId];
  let head = 0;

  while (head < queue.length) {
    const current = queue[head++]!;
    visitedOrder.push(current);
    const currentDepth = depths[current]!;
    if (currentDepth >= maxDepth) continue;

    for (const { neighborId, edge } of graph.getNeighbors(current, directed)) {
      if (!allowsEdge(graph, neighborId, edge.relationshipType, options)) continue;
      if (!visited.has(neighborId)) {
        visited.add(neighborId);
        depths[neighborId] = currentDepth + 1;
        parents[neighborId] = current;
        traversedEdgeIds.push(edge.id);
        queue.push(neighborId);
      }
    }
  }

  return {
    startNodeId,
    visitedOrder,
    depths,
    parents,
    traversedEdgeIds,
  };
}

/**
 * Iterative Depth-First Search (stack-safe on large/deep graphs).
 * Complexity: O(V + E) time, O(V) space.
 */
export function dfs(
  graph: InvestigationGraph,
  startNodeId: string,
  options: TraversalOptions = {},
): TraversalResult {
  if (!graph.hasNode(startNodeId)) {
    return {
      startNodeId,
      visitedOrder: [],
      depths: {},
      parents: {},
      traversedEdgeIds: [],
    };
  }

  const directed = options.directed ?? false;
  const maxDepth = options.maxDepth ?? Number.POSITIVE_INFINITY;

  const visited = new Set<string>();
  const visitedOrder: string[] = [];
  const depths: Record<string, number> = {};
  const parents: Record<string, string | null> = {};
  const traversedEdgeIds: string[] = [];

  const stack: Array<{ nodeId: string; depth: number; parentId: string | null; viaEdgeId: string | null }> = [
    { nodeId: startNodeId, depth: 0, parentId: null, viaEdgeId: null },
  ];

  while (stack.length > 0) {
    const frame = stack.pop()!;
    if (visited.has(frame.nodeId)) continue;

    visited.add(frame.nodeId);
    visitedOrder.push(frame.nodeId);
    depths[frame.nodeId] = frame.depth;
    parents[frame.nodeId] = frame.parentId;
    if (frame.viaEdgeId) traversedEdgeIds.push(frame.viaEdgeId);

    if (frame.depth >= maxDepth) continue;

    const neighbors = graph.getNeighbors(frame.nodeId, directed);
    for (let i = neighbors.length - 1; i >= 0; i -= 1) {
      const { neighborId, edge } = neighbors[i]!;
      if (!allowsEdge(graph, neighborId, edge.relationshipType, options)) continue;
      if (!visited.has(neighborId)) {
        stack.push({
          nodeId: neighborId,
          depth: frame.depth + 1,
          parentId: frame.nodeId,
          viaEdgeId: edge.id,
        });
      }
    }
  }

  return {
    startNodeId,
    visitedOrder,
    depths,
    parents,
    traversedEdgeIds,
  };
}

/**
 * Unweighted Shortest Path Discovery via BFS.
 * Complexity: O(V + E) time, O(V) space.
 */
export function findShortestPath(
  graph: InvestigationGraph,
  sourceId: string,
  targetId: string,
  options: TraversalOptions = {},
): ShortestPathResult {
  if (!graph.hasNode(sourceId) || !graph.hasNode(targetId)) {
    return { found: false, sourceId, targetId, nodeIds: [], edgeIds: [], distance: -1 };
  }
  if (sourceId === targetId) {
    return { found: true, sourceId, targetId, nodeIds: [sourceId], edgeIds: [], distance: 0 };
  }

  const directed = options.directed ?? false;
  const visited = new Set<string>([sourceId]);
  const parentNode = new Map<string, string>();
  const parentEdge = new Map<string, string>();

  const queue: string[] = [sourceId];
  let head = 0;
  let found = false;

  while (head < queue.length) {
    const current = queue[head++]!;
    for (const { neighborId, edge } of graph.getNeighbors(current, directed)) {
      if (!allowsEdge(graph, neighborId, edge.relationshipType, options)) continue;
      if (!visited.has(neighborId)) {
        visited.add(neighborId);
        parentNode.set(neighborId, current);
        parentEdge.set(neighborId, edge.id);
        if (neighborId === targetId) {
          found = true;
          break;
        }
        queue.push(neighborId);
      }
    }
    if (found) break;
  }

  if (!found) {
    return { found: false, sourceId, targetId, nodeIds: [], edgeIds: [], distance: -1 };
  }

  const nodeIds: string[] = [];
  const edgeIds: string[] = [];
  let cursor: string | undefined = targetId;
  while (cursor !== undefined) {
    nodeIds.push(cursor);
    const via = parentEdge.get(cursor);
    if (via) edgeIds.push(via);
    cursor = parentNode.get(cursor);
  }
  nodeIds.reverse();
  edgeIds.reverse();

  return {
    found: true,
    sourceId,
    targetId,
    nodeIds,
    edgeIds,
    distance: edgeIds.length,
  };
}

/**
 * Multi-hop neighborhood discovery grouped by hop ring (1..maxHops).
 * Complexity: O(V + E) time, O(V + E) space.
 */
export function findMultiHopConnections(
  graph: InvestigationGraph,
  startNodeId: string,
  maxHops = 2,
  options: Omit<TraversalOptions, 'maxDepth'> = {},
): MultiHopResult {
  const traversal = bfs(graph, startNodeId, { ...options, maxDepth: maxHops });
  const hops: Record<number, string[]> = {};
  const reachable = new Set<string>();

  for (const nodeId of traversal.visitedOrder) {
    const d = traversal.depths[nodeId] ?? 0;
    if (d === 0) continue;
    reachable.add(nodeId);
    const bucket = hops[d] ?? [];
    bucket.push(nodeId);
    hops[d] = bucket;
  }

  const allNodes = new Set([startNodeId, ...reachable]);
  const edgeIds: string[] = [];
  for (const edge of graph.getEdges()) {
    if (allNodes.has(edge.sourceEntityId) && allNodes.has(edge.targetEntityId)) {
      if (!options.allowedEdgeTypes || options.allowedEdgeTypes.has(edge.relationshipType)) {
        edgeIds.push(edge.id);
      }
    }
  }

  return {
    startNodeId,
    maxHops,
    hops,
    allReachableNodeIds: Array.from(reachable),
    edgeIds,
  };
}

/**
 * Undirected Connected Components sorted by descending component size.
 * Complexity: O(V + E) time, O(V) space.
 */
export function findConnectedComponents(graph: InvestigationGraph): ConnectedComponent[] {
  const visited = new Set<string>();
  const rawComponents: Array<{ nodeIds: string[]; edgeIds: string[] }> = [];

  for (const node of graph.getNodes()) {
    if (visited.has(node.id)) continue;

    const compNodes: string[] = [];
    const compNodeSet = new Set<string>();
    const queue: string[] = [node.id];
    let head = 0;
    visited.add(node.id);

    while (head < queue.length) {
      const cur = queue[head++]!;
      compNodes.push(cur);
      compNodeSet.add(cur);
      for (const { neighborId } of graph.getNeighbors(cur, false)) {
        if (!visited.has(neighborId)) {
          visited.add(neighborId);
          queue.push(neighborId);
        }
      }
    }

    const edgeSet = new Set<string>();
    for (const id of compNodes) {
      for (const { edge } of graph.getNeighbors(id, false)) {
        if (compNodeSet.has(edge.sourceEntityId) && compNodeSet.has(edge.targetEntityId)) {
          edgeSet.add(edge.id);
        }
      }
    }

    rawComponents.push({
      nodeIds: compNodes,
      edgeIds: Array.from(edgeSet),
    });
  }

  rawComponents.sort((a, b) => b.nodeIds.length - a.nodeIds.length);

  return rawComponents.map((comp, idx) => ({
    id: idx + 1,
    nodeIds: comp.nodeIds,
    edgeIds: comp.edgeIds,
    size: comp.nodeIds.length,
  }));
}

/**
 * Degree Centrality (in-degree, out-degree, unique total incident degree, and normalized score).
 * Complexity: O(V + E) time, O(V) space.
 */
export function computeDegreeCentrality(graph: InvestigationGraph): DegreeCentralityEntry[] {
  const n = graph.nodeCount;
  const denom = n > 1 ? n - 1 : 1;

  const entries: DegreeCentralityEntry[] = graph.getNodes().map((node) => {
    const outEdges = new Set(graph.getOutgoing(node.id).map((e) => e.edge.id));
    const inEdges = new Set(graph.getIncoming(node.id).map((e) => e.edge.id));
    const totalEdges = new Set(graph.getNeighbors(node.id, false).map((e) => e.edge.id));
    const totalDegree = totalEdges.size;

    return {
      nodeId: node.id,
      inDegree: inEdges.size,
      outDegree: outEdges.size,
      totalDegree,
      normalized: n > 1 ? Number((totalDegree / denom).toFixed(4)) : 0,
    };
  });

  entries.sort((a, b) => b.totalDegree - a.totalDegree || a.nodeId.localeCompare(b.nodeId));
  return entries;
}

/**
 * Brandes' Algorithm for exact unweighted Betweenness Centrality.
 *
 * Complexity:
 * - Time:  O(V * E)
 * - Space: O(V + E)
 *
 * Guards against expensive computation on massive graphs via `maxNodes` (default 500).
 */
export function computeBetweennessCentrality(
  graph: InvestigationGraph,
  options: { directed?: boolean; maxNodes?: number } = {},
): BetweennessCentralityResult {
  const maxNodes = options.maxNodes ?? 500;
  const directed = options.directed ?? false;
  const nodes = graph.getNodes();
  const n = nodes.length;

  if (n > maxNodes) {
    return {
      computed: false,
      skippedReason: `Graph has ${n} nodes, exceeding exact Brandes centrality threshold (${maxNodes}). Filter the graph or extract a subgraph to compute exact betweenness.`,
      entries: [],
    };
  }

  const cb = new Map<string, number>();
  for (const node of nodes) {
    cb.set(node.id, 0);
  }

  for (const sNode of nodes) {
    const s = sNode.id;
    const stack: string[] = [];
    const predecessors = new Map<string, string[]>();
    const sigma = new Map<string, number>();
    const dist = new Map<string, number>();

    for (const node of nodes) {
      predecessors.set(node.id, []);
      sigma.set(node.id, 0);
      dist.set(node.id, -1);
    }

    sigma.set(s, 1);
    dist.set(s, 0);
    const queue: string[] = [s];
    let head = 0;

    while (head < queue.length) {
      const v = queue[head++]!;
      stack.push(v);
      const distV = dist.get(v)!;
      const sigmaV = sigma.get(v)!;

      // Deduplicate parallel edges between same neighbor pair
      const seenNeighbors = new Set<string>();
      for (const { neighborId: w } of graph.getNeighbors(v, directed)) {
        if (w === v || seenNeighbors.has(w)) continue;
        seenNeighbors.add(w);

        const distW = dist.get(w)!;
        if (distW < 0) {
          queue.push(w);
          dist.set(w, distV + 1);
        }
        if (dist.get(w) === distV + 1) {
          sigma.set(w, sigma.get(w)! + sigmaV);
          predecessors.get(w)!.push(v);
        }
      }
    }

    const delta = new Map<string, number>();
    for (const node of nodes) {
      delta.set(node.id, 0);
    }

    while (stack.length > 0) {
      const w = stack.pop()!;
      const sigmaW = sigma.get(w)!;
      const deltaW = delta.get(w)!;
      for (const v of predecessors.get(w)!) {
        const contrib = (sigma.get(v)! / sigmaW) * (1 + deltaW);
        delta.set(v, delta.get(v)! + contrib);
      }
      if (w !== s) {
        cb.set(w, cb.get(w)! + deltaW);
      }
    }
  }

  // Undirected graphs count every pair (s, t) twice
  const scale = directed ? 1 : 0.5;
  const normDenom = n > 2 ? (directed ? (n - 1) * (n - 2) : ((n - 1) * (n - 2)) / 2) : 1;

  const entries: BetweennessCentralityEntry[] = nodes.map((node) => {
    const raw = (cb.get(node.id) ?? 0) * scale;
    const normalized = n > 2 ? raw / normDenom : 0;
    return {
      nodeId: node.id,
      score: Number(raw.toFixed(4)),
      normalized: Number(normalized.toFixed(4)),
    };
  });

  entries.sort((a, b) => b.score - a.score || a.nodeId.localeCompare(b.nodeId));
  return {
    computed: true,
    skippedReason: null,
    entries,
  };
}

function canonicalCycleKey(nodeIds: string[], undirected: boolean): string {
  if (nodeIds.length === 0) return '';
  let minIdx = 0;
  for (let i = 1; i < nodeIds.length; i += 1) {
    if (nodeIds[i]! < nodeIds[minIdx]!) minIdx = i;
  }
  const forward = [...nodeIds.slice(minIdx), ...nodeIds.slice(0, minIdx)].join('->');
  if (!undirected) return forward;

  const reversed = [...nodeIds].reverse();
  let revMin = 0;
  for (let i = 1; i < reversed.length; i += 1) {
    if (reversed[i]! < reversed[revMin]!) revMin = i;
  }
  const backward = [...reversed.slice(revMin), ...reversed.slice(0, revMin)].join('->');
  return forward < backward ? forward : backward;
}

/**
 * Cycle Detection using three-color DFS (directed) or parent-tracked DFS (undirected).
 * Complexity: O(V + E) for fundamental cycles (bounded by maxCycles).
 */
export function detectCycles(
  graph: InvestigationGraph,
  options: { directed?: boolean; maxCycles?: number } = {},
): CycleResult[] {
  const directed = options.directed ?? true;
  const maxCycles = options.maxCycles ?? 50;

  const state = new Map<string, 0 | 1 | 2>(); // 0=unvisited, 1=visiting, 2=done
  const pathNodes: string[] = [];
  const pathEdges: string[] = [];
  const seenKeys = new Set<string>();
  const cycles: CycleResult[] = [];

  const dfsVisit = (u: string, parentEdgeId: string | null) => {
    if (cycles.length >= maxCycles) return;
    state.set(u, 1);
    pathNodes.push(u);

    for (const { neighborId: v, edge } of graph.getNeighbors(u, directed)) {
      if (cycles.length >= maxCycles) break;
      if (!directed && edge.id === parentEdgeId) continue;

      const vState = state.get(v) ?? 0;
      if (vState === 0) {
        pathEdges.push(edge.id);
        dfsVisit(v, edge.id);
        pathEdges.pop();
      } else if (vState === 1) {
        const startIdx = pathNodes.indexOf(v);
        if (startIdx !== -1) {
          const cycleNodes = pathNodes.slice(startIdx);
          const cycleEdges = [...pathEdges.slice(startIdx), edge.id];
          // For undirected view, ignore trivial 2-node back-and-forth on a single edge
          if (!directed && cycleNodes.length < 3 && new Set(cycleEdges).size < 2) {
            continue;
          }
          const key = canonicalCycleKey(cycleNodes, !directed);
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            cycles.push({
              nodeIds: cycleNodes,
              edgeIds: cycleEdges,
              length: cycleNodes.length,
            });
          }
        }
      }
    }

    pathNodes.pop();
    state.set(u, 2);
  };

  for (const node of graph.getNodes()) {
    if (cycles.length >= maxCycles) break;
    if ((state.get(node.id) ?? 0) === 0) {
      dfsVisit(node.id, null);
    }
  }

  return cycles;
}

/**
 * Extracts a filtered induced subgraph without mutating the source graph.
 * Complexity: O(V + E) time.
 */
export function extractSubgraph(
  graph: InvestigationGraph,
  filter: GraphFilterOptions,
): InvestigationGraph {
  const q = filter.searchQuery?.trim().toLowerCase() ?? '';
  const keptNodes = graph.getNodes().filter((node) => {
    if (filter.hiddenNodeIds?.has(node.id)) return false;
    if (filter.includeNodeIds && !filter.includeNodeIds.has(node.id)) return false;
    if (filter.nodeTypes && !filter.nodeTypes.has(node.entityType)) return false;
    if (q) {
      const matchesName = node.name.toLowerCase().includes(q);
      const matchesAlias = (node.aliases ?? []).some((a) => a.toLowerCase().includes(q));
      if (!matchesName && !matchesAlias) return false;
    }
    return true;
  });

  const keptIds = new Set(keptNodes.map((n) => n.id));
  const keptEdges = graph.getEdges().filter((edge) => {
    if (!keptIds.has(edge.sourceEntityId) || !keptIds.has(edge.targetEntityId)) return false;
    if (filter.edgeTypes && !filter.edgeTypes.has(edge.relationshipType)) return false;
    return true;
  });

  return new InvestigationGraph(keptNodes, keptEdges);
}

/**
 * Extracts a k-hop ego subgraph centered around `centerNodeId`.
 */
export function extractEgoSubgraph(
  graph: InvestigationGraph,
  centerNodeId: string,
  hops = 1,
  options: Omit<TraversalOptions, 'maxDepth'> = {},
): InvestigationGraph {
  const multiHop = findMultiHopConnections(graph, centerNodeId, hops, options);
  const includeNodeIds = new Set([centerNodeId, ...multiHop.allReachableNodeIds]);
  return extractSubgraph(graph, {
    includeNodeIds,
    edgeTypes: options.allowedEdgeTypes,
    nodeTypes: options.allowedNodeTypes,
  });
}

/**
 * Runs complete structural analytics on a graph snapshot.
 */
export function analyzeGraph(
  graph: InvestigationGraph,
  options: { directedBetweenness?: boolean; maxBetweennessNodes?: number } = {},
): GraphAnalyticsSummary {
  const start = performance.now();
  const v = graph.nodeCount;
  const e = graph.edgeCount;
  const maxUndirectedEdges = v > 1 ? (v * (v - 1)) / 2 : 0;
  const density = maxUndirectedEdges > 0 ? Number(Math.min(1, e / maxUndirectedEdges).toFixed(4)) : 0;

  const components = findConnectedComponents(graph);
  const degreeCentrality = computeDegreeCentrality(graph);
  const betweennessCentrality = computeBetweennessCentrality(graph, {
    directed: options.directedBetweenness ?? false,
    maxNodes: options.maxBetweennessNodes ?? 500,
  });
  const cycles = detectCycles(graph, { directed: true, maxCycles: 40 });

  return {
    nodeCount: v,
    edgeCount: e,
    density,
    componentCount: components.length,
    components,
    degreeCentrality,
    betweennessCentrality,
    cycles,
    durationMs: Math.max(0, Math.round(performance.now() - start)),
  };
}
