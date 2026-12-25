import type { EntityType, RelationshipType } from '@obscura/shared';
import type { GraphEdge, GraphNode } from './types.js';

export interface NeighborEntry {
  readonly neighborId: string;
  readonly edge: GraphEdge;
}

/**
 * Adjacency-indexed graph data structure for investigative relationship networks.
 *
 * Indexes maintained incrementally:
 * - nodes: Map<nodeId, GraphNode> (O(1) lookup)
 * - edges: Map<edgeId, GraphEdge> (O(1) lookup)
 * - outgoing / incoming / incident adjacency maps (O(deg(v)) neighbor traversal)
 * - nodesByType / edgesByType secondary indexes (O(1) type-filtered lookups)
 */
export class InvestigationGraph {
  private readonly nodesMap = new Map<string, GraphNode>();
  private readonly edgesMap = new Map<string, GraphEdge>();
  private readonly outgoingAdj = new Map<string, NeighborEntry[]>();
  private readonly incomingAdj = new Map<string, NeighborEntry[]>();
  private readonly undirectedAdj = new Map<string, NeighborEntry[]>();
  private readonly nodesByType = new Map<EntityType, Set<string>>();
  private readonly edgesByType = new Map<RelationshipType, Set<string>>();
  private _version = 0;

  constructor(nodes: readonly GraphNode[] = [], edges: readonly GraphEdge[] = []) {
    for (const node of nodes) {
      this.addNode(node);
    }
    for (const edge of edges) {
      this.addEdge(edge);
    }
  }

  get version(): number {
    return this._version;
  }

  get nodeCount(): number {
    return this.nodesMap.size;
  }

  get edgeCount(): number {
    return this.edgesMap.size;
  }

  hasNode(nodeId: string): boolean {
    return this.nodesMap.has(nodeId);
  }

  getNode(nodeId: string): GraphNode | undefined {
    return this.nodesMap.get(nodeId);
  }

  getEdge(edgeId: string): GraphEdge | undefined {
    return this.edgesMap.get(edgeId);
  }

  getNodes(): GraphNode[] {
    return Array.from(this.nodesMap.values());
  }

  getEdges(): GraphEdge[] {
    return Array.from(this.edgesMap.values());
  }

  getNodesByType(type: EntityType): GraphNode[] {
    const ids = this.nodesByType.get(type);
    if (!ids) return [];
    const out: GraphNode[] = [];
    for (const id of ids) {
      const node = this.nodesMap.get(id);
      if (node) out.push(node);
    }
    return out;
  }

  getEdgesByType(type: RelationshipType): GraphEdge[] {
    const ids = this.edgesByType.get(type);
    if (!ids) return [];
    const out: GraphEdge[] = [];
    for (const id of ids) {
      const edge = this.edgesMap.get(id);
      if (edge) out.push(edge);
    }
    return out;
  }

  addNode(node: GraphNode): this {
    const existing = this.nodesMap.get(node.id);
    if (existing && existing.entityType !== node.entityType) {
      this.nodesByType.get(existing.entityType)?.delete(node.id);
    }
    this.nodesMap.set(node.id, node);
    if (!this.outgoingAdj.has(node.id)) this.outgoingAdj.set(node.id, []);
    if (!this.incomingAdj.has(node.id)) this.incomingAdj.set(node.id, []);
    if (!this.undirectedAdj.has(node.id)) this.undirectedAdj.set(node.id, []);

    let typeSet = this.nodesByType.get(node.entityType);
    if (!typeSet) {
      typeSet = new Set();
      this.nodesByType.set(node.entityType, typeSet);
    }
    typeSet.add(node.id);
    this._version += 1;
    return this;
  }

  removeNode(nodeId: string): boolean {
    const node = this.nodesMap.get(nodeId);
    if (!node) return false;

    const incident = [...(this.undirectedAdj.get(nodeId) ?? [])];
    for (const entry of incident) {
      this.removeEdge(entry.edge.id);
    }

    this.nodesMap.delete(nodeId);
    this.outgoingAdj.delete(nodeId);
    this.incomingAdj.delete(nodeId);
    this.undirectedAdj.delete(nodeId);
    this.nodesByType.get(node.entityType)?.delete(nodeId);
    this._version += 1;
    return true;
  }

  addEdge(edge: GraphEdge): this {
    if (!this.nodesMap.has(edge.sourceEntityId) || !this.nodesMap.has(edge.targetEntityId)) {
      return this;
    }
    if (this.edgesMap.has(edge.id)) {
      this.removeEdge(edge.id);
    }

    this.edgesMap.set(edge.id, edge);
    let typeSet = this.edgesByType.get(edge.relationshipType);
    if (!typeSet) {
      typeSet = new Set();
      this.edgesByType.set(edge.relationshipType, typeSet);
    }
    typeSet.add(edge.id);

    const u = edge.sourceEntityId;
    const v = edge.targetEntityId;

    this.outgoingAdj.get(u)!.push({ neighborId: v, edge });
    this.incomingAdj.get(v)!.push({ neighborId: u, edge });

    if (edge.directionality === 'undirected' || edge.directionality === 'bidirectional') {
      if (u !== v) {
        this.outgoingAdj.get(v)!.push({ neighborId: u, edge });
        this.incomingAdj.get(u)!.push({ neighborId: v, edge });
      }
    }

    this.undirectedAdj.get(u)!.push({ neighborId: v, edge });
    if (u !== v) {
      this.undirectedAdj.get(v)!.push({ neighborId: u, edge });
    }

    this._version += 1;
    return this;
  }

  removeEdge(edgeId: string): boolean {
    const edge = this.edgesMap.get(edgeId);
    if (!edge) return false;

    const u = edge.sourceEntityId;
    const v = edge.targetEntityId;

    const strip = (map: Map<string, NeighborEntry[]>, key: string) => {
      const list = map.get(key);
      if (!list) return;
      map.set(
        key,
        list.filter((entry) => entry.edge.id !== edgeId),
      );
    };

    strip(this.outgoingAdj, u);
    strip(this.outgoingAdj, v);
    strip(this.incomingAdj, u);
    strip(this.incomingAdj, v);
    strip(this.undirectedAdj, u);
    strip(this.undirectedAdj, v);

    this.edgesMap.delete(edgeId);
    this.edgesByType.get(edge.relationshipType)?.delete(edgeId);
    this._version += 1;
    return true;
  }

  getNeighbors(nodeId: string, directed = false): readonly NeighborEntry[] {
    if (directed) {
      return this.outgoingAdj.get(nodeId) ?? [];
    }
    return this.undirectedAdj.get(nodeId) ?? [];
  }

  getIncoming(nodeId: string): readonly NeighborEntry[] {
    return this.incomingAdj.get(nodeId) ?? [];
  }

  getOutgoing(nodeId: string): readonly NeighborEntry[] {
    return this.outgoingAdj.get(nodeId) ?? [];
  }
}
