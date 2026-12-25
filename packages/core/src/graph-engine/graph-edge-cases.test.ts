import { describe, expect, it } from 'vitest';
import {
  analyzeGraph,
  bfs,
  computeBetweennessCentrality,
  detectCycles,
  extractSubgraph,
  findConnectedComponents,
  findShortestPath,
  InvestigationGraph,
  type GraphEdge,
  type GraphNode,
} from './index.js';

describe('@obscura/core graph-engine edge cases & large-graph resilience', () => {
  it('handles empty graphs and missing start/target nodes safely without throwing', () => {
    const empty = new InvestigationGraph([], []);
    expect(empty.nodeCount).toBe(0);
    expect(empty.edgeCount).toBe(0);
    expect(bfs(empty, 'non-existent').visitedOrder).toEqual([]);
    expect(findShortestPath(empty, 'a', 'b').found).toBe(false);
    expect(findConnectedComponents(empty)).toEqual([]);
    expect(detectCycles(empty)).toEqual([]);
    const summary = analyzeGraph(empty);
    expect(summary.density).toBe(0);
    expect(summary.componentCount).toBe(0);
  });

  it('detects disconnected components, isolated singletons, self-loops, and circular paths', () => {
    const nodes: GraphNode[] = [
      { id: 'a', entityType: 'person', name: 'Alice' },
      { id: 'b', entityType: 'person', name: 'Bob' },
      { id: 'c', entityType: 'organization', name: 'Corp' },
      { id: 'd', entityType: 'account', name: 'Shell-1' },
      { id: 'e', entityType: 'account', name: 'Shell-2' },
      { id: 'solo', entityType: 'location', name: 'Isolated Island' },
    ];
    const edges: GraphEdge[] = [
      {
        id: 'e1',
        sourceEntityId: 'a',
        targetEntityId: 'b',
        relationshipType: 'KNOWN_ASSOCIATE',
        directionality: 'directed',
      },
      {
        id: 'e2',
        sourceEntityId: 'b',
        targetEntityId: 'c',
        relationshipType: 'WORKED_FOR',
        directionality: 'directed',
      },
      {
        id: 'e3',
        sourceEntityId: 'c',
        targetEntityId: 'a',
        relationshipType: 'CONNECTED_TO',
        directionality: 'directed',
      },
      {
        id: 'e4',
        sourceEntityId: 'd',
        targetEntityId: 'e',
        relationshipType: 'SENT_TO',
        directionality: 'directed',
      },
      {
        id: 'e5',
        sourceEntityId: 'e',
        targetEntityId: 'd',
        relationshipType: 'SENT_TO',
        directionality: 'directed',
      },
    ];

    const graph = new InvestigationGraph(nodes, edges);
    const components = findConnectedComponents(graph);
    expect(components).toHaveLength(3);
    expect(components.map((c) => c.size).sort((x, y) => x - y)).toEqual([1, 2, 3]);

    // Path across disconnected components must cleanly return found: false
    expect(findShortestPath(graph, 'a', 'd').found).toBe(false);
    expect(findShortestPath(graph, 'a', 'solo').found).toBe(false);

    // Directed cycles detected across both cyclic components
    const cycles = detectCycles(graph, { directed: true, maxCycles: 10 });
    expect(cycles.length).toBeGreaterThanOrEqual(2);
    expect(cycles.some((c) => c.length === 3)).toBe(true);
    expect(cycles.some((c) => c.length === 2)).toBe(true);
  });

  it('scales cleanly on a 1,000-node graph and enforces betweenness safety cap', () => {
    const nodes: GraphNode[] = Array.from({ length: 1000 }, (_, i) => ({
      id: `node-${i}`,
      entityType: i % 2 === 0 ? 'person' : 'organization',
      name: `Node ${i}`,
    }));
    const edges: GraphEdge[] = [];
    for (let i = 0; i < 999; i += 1) {
      edges.push({
        id: `chain-${i}`,
        sourceEntityId: `node-${i}`,
        targetEntityId: `node-${i + 1}`,
        relationshipType: 'CONNECTED_TO',
        directionality: 'directed',
      });
    }
    // Add shortcut chords to create cycles and short paths
    for (let i = 0; i < 1000; i += 20) {
      edges.push({
        id: `chord-${i}`,
        sourceEntityId: `node-${(i + 50) % 1000}`,
        targetEntityId: `node-${i}`,
        relationshipType: 'SENT_TO',
        directionality: 'directed',
      });
    }

    const graph = new InvestigationGraph(nodes, edges);
    const traversal = bfs(graph, 'node-0');
    expect(traversal.visitedOrder).toHaveLength(1000);

    const sp = findShortestPath(graph, 'node-0', 'node-999');
    expect(sp.found).toBe(true);
    expect(sp.distance).toBeLessThan(100);

    const skippedBtw = computeBetweennessCentrality(graph, { maxNodes: 250 });
    expect(skippedBtw.computed).toBe(false);
    expect(skippedBtw.skippedReason).toMatch(/250/);

    const sub = extractSubgraph(graph, { nodeTypes: new Set(['person']) });
    expect(sub.nodeCount).toBe(500);
    // Original graph must remain immutable
    expect(graph.nodeCount).toBe(1000);
  });
});
