import { describe, expect, it } from 'vitest';
import {
  analyzeGraph,
  bfs,
  computeBetweennessCentrality,
  computeDegreeCentrality,
  computeForceLayout,
  detectCycles,
  dfs,
  extractEgoSubgraph,
  extractSubgraph,
  findConnectedComponents,
  findMultiHopConnections,
  findShortestPath,
  InvestigationGraph,
  type GraphEdge,
  type GraphNode,
} from './index.js';

function node(id: string, entityType: GraphNode['entityType'] = 'person', extra: Partial<GraphNode> = {}): GraphNode {
  return { id, entityType, name: `Node ${id}`, ...extra };
}

function edge(
  id: string,
  sourceEntityId: string,
  targetEntityId: string,
  relationshipType: GraphEdge['relationshipType'] = 'CONNECTED_TO',
  directionality: GraphEdge['directionality'] = 'directed',
): GraphEdge {
  return { id, sourceEntityId, targetEntityId, relationshipType, directionality };
}

describe('@obscura/core graph-engine', () => {
  it('supports incremental updates, secondary type indexes, and cascading node removal', () => {
    const g = new InvestigationGraph(
      [node('a', 'person'), node('b', 'organization'), node('c', 'location')],
      [edge('e1', 'a', 'b', 'WORKED_FOR'), edge('e2', 'b', 'c', 'LOCATED_AT')],
    );

    expect(g.nodeCount).toBe(3);
    expect(g.edgeCount).toBe(2);
    expect(g.getNodesByType('person').map((n) => n.id)).toEqual(['a']);
    expect(g.getEdgesByType('WORKED_FOR').map((e) => e.id)).toEqual(['e1']);

    g.removeNode('b');
    expect(g.nodeCount).toBe(2);
    expect(g.edgeCount).toBe(0);
  });

  it('performs BFS, iterative DFS, shortest path, and multi-hop discovery accurately', () => {
    const g = new InvestigationGraph(
      [node('a'), node('b'), node('c'), node('d'), node('e'), node('z')],
      [
        edge('e1', 'a', 'b'),
        edge('e2', 'b', 'c'),
        edge('e3', 'c', 'e'),
        edge('e4', 'a', 'd'),
        edge('e5', 'd', 'e'),
      ],
    );

    const bfsRes = bfs(g, 'a', { directed: true });
    expect(bfsRes.depths).toEqual({ a: 0, b: 1, d: 1, c: 2, e: 2 });

    const dfsRes = dfs(g, 'a', { directed: true });
    expect(dfsRes.visitedOrder).toHaveLength(5);
    expect(dfsRes.visitedOrder[0]).toBe('a');

    // Shortest path a -> e should take 2-hop a -> d -> e instead of 3-hop a -> b -> c -> e
    const path = findShortestPath(g, 'a', 'e', { directed: true });
    expect(path.found).toBe(true);
    expect(path.distance).toBe(2);
    expect(path.nodeIds).toEqual(['a', 'd', 'e']);
    expect(path.edgeIds).toEqual(['e4', 'e5']);

    // Unreachable isolated node z
    expect(findShortestPath(g, 'a', 'z').found).toBe(false);

    // Multi-hop rings from a
    const multi = findMultiHopConnections(g, 'a', 2, { directed: true });
    expect(multi.hops[1]?.sort()).toEqual(['b', 'd']);
    expect(multi.hops[2]?.sort()).toEqual(['c', 'e']);
  });

  it('computes exact Brandes betweenness centrality on path and star topologies and enforces node budget', () => {
    // Undirected path: a - b - c - d - e
    // Exact undirected betweenness scores: c = 4, b = 3, d = 3, a = 0, e = 0
    const pathGraph = new InvestigationGraph(
      [node('a'), node('b'), node('c'), node('d'), node('e')],
      [
        edge('e1', 'a', 'b', 'CONNECTED_TO', 'undirected'),
        edge('e2', 'b', 'c', 'CONNECTED_TO', 'undirected'),
        edge('e3', 'c', 'd', 'CONNECTED_TO', 'undirected'),
        edge('e4', 'd', 'e', 'CONNECTED_TO', 'undirected'),
      ],
    );

    const bc = computeBetweennessCentrality(pathGraph, { directed: false });
    expect(bc.computed).toBe(true);
    const byId = Object.fromEntries(bc.entries.map((e) => [e.nodeId, e.score]));
    expect(byId).toEqual({ a: 0, b: 3, c: 4, d: 3, e: 0 });

    const deg = computeDegreeCentrality(pathGraph);
    expect(deg.find((d) => d.nodeId === 'c')?.totalDegree).toBe(2);
    expect(deg.find((d) => d.nodeId === 'a')?.totalDegree).toBe(1);

    // Budget guard skips cleanly
    const skipped = computeBetweennessCentrality(pathGraph, { maxNodes: 3 });
    expect(skipped.computed).toBe(false);
    expect(skipped.skippedReason).toContain('threshold (3)');
  });

  it('finds connected components and detects directed cycles accurately', () => {
    const g = new InvestigationGraph(
      [node('a'), node('b'), node('c'), node('x'), node('y')],
      [
        edge('e1', 'a', 'b'),
        edge('e2', 'b', 'c'),
        edge('e3', 'c', 'a'),
        edge('e4', 'x', 'y'),
      ],
    );

    const components = findConnectedComponents(g);
    expect(components).toHaveLength(2);
    expect(components[0]?.size).toBe(3);
    expect(components[1]?.size).toBe(2);

    const cycles = detectCycles(g, { directed: true });
    expect(cycles).toHaveLength(1);
    expect(cycles[0]?.length).toBe(3);
    expect([...cycles[0]!.nodeIds].sort()).toEqual(['a', 'b', 'c']);
  });

  it('extracts filtered and ego subgraphs cleanly', () => {
    const g = new InvestigationGraph(
      [
        node('p1', 'person', { name: 'Elena Vance' }),
        node('o1', 'organization', { name: 'Meridian Shipping' }),
        node('l1', 'location', { name: 'Berth 4' }),
        node('p2', 'person', { name: 'Hidden Witness' }),
      ],
      [
        edge('e1', 'p1', 'o1', 'WORKED_FOR'),
        edge('e2', 'o1', 'l1', 'LOCATED_AT'),
        edge('e3', 'p2', 'o1', 'WORKED_FOR'),
      ],
    );

    const filtered = extractSubgraph(g, {
      hiddenNodeIds: new Set(['p2']),
      edgeTypes: new Set(['WORKED_FOR']),
    });
    expect(filtered.nodeCount).toBe(3);
    expect(filtered.edgeCount).toBe(1);

    const ego1 = extractEgoSubgraph(g, 'p1', 1);
    expect(ego1.getNodes().map((n) => n.id).sort()).toEqual(['o1', 'p1']);
  });

  it('computes deterministic force layout while keeping pinned nodes fixed', () => {
    const g = new InvestigationGraph(
      [
        node('pin', 'person', { pinned: true, graphX: 250, graphY: 320 }),
        node('n1', 'person'),
        node('n2', 'organization'),
      ],
      [edge('e1', 'pin', 'n1'), edge('e2', 'n1', 'n2')],
    );

    const layoutA = computeForceLayout(g, { iterations: 50 });
    const layoutB = computeForceLayout(g, { iterations: 50 });

    expect(layoutA.pin).toEqual({ x: 250, y: 320, pinned: true });
    expect(layoutA).toEqual(layoutB);
  });

  it('analyzes a 500-node graph cleanly within budget', () => {
    const nodes: GraphNode[] = [];
    const edges: GraphEdge[] = [];
    for (let i = 0; i < 500; i += 1) {
      nodes.push(node(`n${i}`, i % 3 === 0 ? 'person' : 'organization'));
      if (i > 0) {
        edges.push(edge(`e${i}`, `n${i - 1}`, `n${i}`));
      }
      if (i > 5 && i % 10 === 0) {
        edges.push(edge(`c${i}`, `n${i}`, `n${i - 5}`));
      }
    }
    const g = new InvestigationGraph(nodes, edges);
    const summary = analyzeGraph(g, { maxBetweennessNodes: 200 });
    expect(summary.nodeCount).toBe(500);
    expect(summary.componentCount).toBe(1);
    expect(summary.cycles.length).toBeGreaterThan(0);
    expect(summary.betweennessCentrality.computed).toBe(false);
  });
});
