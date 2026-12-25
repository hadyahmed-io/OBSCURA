import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Cpu,
  Edit3,
  Eye,
  EyeOff,
  Filter,
  GitBranch,
  Link2,
  Pin,
  PinOff,
  Plus,
  Route,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  findMultiHopConnections,
  findShortestPath,
  InvestigationGraph,
  type GraphAnalyticsSummary,
  type LayoutPosition,
  type ShortestPathResult,
} from '@obscura/core';
import {
  ENTITY_TYPES,
  formatCategoryLabel,
  RELATIONSHIP_TYPES,
  type EntitySummary,
  type EntityType,
  type InvestigationGraphPayload,
  type RelationshipRecord,
  type RelationshipType,
} from '@obscura/shared';
import {
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  ContextMenu,
  EmptyState,
  Input,
  Panel,
  Select,
  type ContextMenuItem,
  type SelectOption,
} from '@obscura/ui';
import { api, ApiClientError } from '../../api/client.js';
import { runGraphAnalysisInWorker, type GraphWorkerHandle } from '../../lib/graph-worker.js';
import { useToastStore } from '../../stores/ui-store.js';
import { EntityFormModal } from './EntityFormModal.js';
import { ENTITY_VISUALS, formatRelationshipLabel } from './graph-palette.js';
import { GraphCanvas } from './GraphCanvas.js';
import { RelationshipFormModal } from './RelationshipFormModal.js';

interface GraphExplorerViewProps {
  investigationId: string;
  initialFocusEntityId?: string | null;
  onGraphMutated?: () => void;
}

export function GraphExplorerView({
  investigationId,
  initialFocusEntityId,
  onGraphMutated,
}: GraphExplorerViewProps) {
  const pushToast = useToastStore((s) => s.push);
  const workerRef = useRef<GraphWorkerHandle | null>(null);

  const [payload, setPayload] = useState<InvestigationGraphPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Layout & analytics computed in Web Worker
  const [positions, setPositions] = useState<Record<string, LayoutPosition>>({});
  const [layoutRevision, setLayoutRevision] = useState(0);
  const [layoutDirty, setLayoutDirty] = useState(false);
  const [savingLayout, setSavingLayout] = useState(false);
  const [analytics, setAnalytics] = useState<GraphAnalyticsSummary | null>(null);
  const [workerBusy, setWorkerBusy] = useState(false);
  const [workerStage, setWorkerStage] = useState('');

  // Interactive selection, filtering, search, hidden nodes
  const [selectedNodeIds, setSelectedNodeIds] = useState<Set<string>>(() =>
    initialFocusEntityId ? new Set([initialFocusEntityId]) : new Set(),
  );
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [focusNodeId, setFocusNodeId] = useState<string | null>(initialFocusEntityId ?? null);

  const [searchQuery, setSearchQuery] = useState('');
  const [hiddenNodeIds, setHiddenNodeIds] = useState<Set<string>>(new Set());
  const [activeNodeTypes, setActiveNodeTypes] = useState<Set<EntityType>>(
    () => new Set(ENTITY_TYPES),
  );
  const [activeEdgeTypes, setActiveEdgeTypes] = useState<Set<RelationshipType>>(
    () => new Set(RELATIONSHIP_TYPES),
  );

  // Side panels & tools
  const [showFilters, setShowFilters] = useState(false);
  const [showPathFinder, setShowPathFinder] = useState(false);
  const [contextMenu, setContextMenu] = useState<
    | { kind: 'node'; id: string; x: number; y: number }
    | { kind: 'edge'; id: string; x: number; y: number }
    | null
  >(null);
  const [showAnalytics, setShowAnalytics] = useState(false);

  // Path finder state
  const [pathSourceId, setPathSourceId] = useState('');
  const [pathTargetId, setPathTargetId] = useState('');
  const [pathDirected, setPathDirected] = useState(false);
  const [pathResult, setPathResult] = useState<ShortestPathResult | null>(null);

  // Highlighted subset (from path finder, ego expand, or analytics cycle/component click)
  const [highlightedNodeIds, setHighlightedNodeIds] = useState<Set<string> | null>(null);
  const [highlightedEdgeIds, setHighlightedEdgeIds] = useState<Set<string> | null>(null);
  const [highlightBanner, setHighlightBanner] = useState<string | null>(null);

  // Modals
  const [entityModalOpen, setEntityModalOpen] = useState(false);
  const [editingEntity, setEditingEntity] = useState<EntitySummary | null>(null);
  const [relModalOpen, setRelModalOpen] = useState(false);
  const [editingRel, setEditingRel] = useState<RelationshipRecord | null>(null);
  const [relDefaultSource, setRelDefaultSource] = useState<string | undefined>(undefined);
  const [relDefaultTarget, setRelDefaultTarget] = useState<string | undefined>(undefined);
  const [deletingNode, setDeletingNode] = useState<EntitySummary | null>(null);
  const [deletingEdge, setDeletingEdge] = useState<RelationshipRecord | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);

  const runWorkerCompute = useCallback(
    (nodes: EntitySummary[], edges: RelationshipRecord[], computeLayout: boolean) => {
      workerRef.current?.cancel();
      setWorkerBusy(true);
      setWorkerStage(computeLayout ? 'Running force layout…' : 'Analyzing graph…');

      const handle = runGraphAnalysisInWorker(
        {
          nodes: nodes.map((n) => ({
            id: n.id,
            entityType: n.entityType,
            name: n.name,
            aliases: n.aliases,
            confidence: n.confidence,
            pinned: n.pinned,
            graphX: n.graphX,
            graphY: n.graphY,
          })),
          edges: edges.map((e) => ({
            id: e.id,
            sourceEntityId: e.sourceEntityId,
            targetEntityId: e.targetEntityId,
            relationshipType: e.relationshipType,
            directionality: e.directionality,
            confidence: e.confidence,
            assessmentStatus: e.assessmentStatus,
            supportingEvidenceIds: e.supportingEvidenceIds,
          })),
          computeLayout,
          layoutOptions: { width: 1000, height: 640 },
        },
        (_ratio, stage) => setWorkerStage(stage),
      );
      workerRef.current = handle;

      handle.promise
        .then((res) => {
          setAnalytics(res.analytics);
          if (res.layout) {
            setPositions(res.layout);
            setLayoutRevision((r) => r + 1);
          }
          setWorkerBusy(false);
        })
        .catch(() => {
          setWorkerBusy(false);
        });
    },
    [],
  );

  const loadGraph = useCallback(
    async (forceReLayout = false) => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.graph.get(investigationId);
        setPayload(res);
        setLayoutDirty(false);

        const missingCoords = res.nodes.some(
          (n) => typeof n.graphX !== 'number' || typeof n.graphY !== 'number',
        );

        if (!missingCoords && !forceReLayout) {
          const savedPos: Record<string, LayoutPosition> = {};
          for (const n of res.nodes) {
            savedPos[n.id] = { x: n.graphX!, y: n.graphY!, pinned: n.pinned };
          }
          setPositions(savedPos);
          runWorkerCompute(res.nodes, res.edges, false);
        } else {
          runWorkerCompute(res.nodes, res.edges, true);
        }
      } catch (err) {
        setError(err instanceof ApiClientError ? err.message : 'Unable to load relationship graph.');
      } finally {
        setLoading(false);
      }
    },
    [investigationId, runWorkerCompute],
  );

  useEffect(() => {
    void loadGraph(false);
    return () => {
      workerRef.current?.cancel();
    };
  }, [loadGraph]);

  // Filtered graph model for rendering & interactive traversal
  const filteredNodes = useMemo(() => {
    if (!payload) return [];
    return payload.nodes.filter(
      (n) => activeNodeTypes.has(n.entityType) && !hiddenNodeIds.has(n.id),
    );
  }, [payload, activeNodeTypes, hiddenNodeIds]);

  const filteredNodeSet = useMemo(() => new Set(filteredNodes.map((n) => n.id)), [filteredNodes]);

  const filteredEdges = useMemo(() => {
    if (!payload) return [];
    return payload.edges.filter(
      (e) =>
        activeEdgeTypes.has(e.relationshipType) &&
        filteredNodeSet.has(e.sourceEntityId) &&
        filteredNodeSet.has(e.targetEntityId),
    );
  }, [payload, activeEdgeTypes, filteredNodeSet]);

  const activeGraphInstance = useMemo(
    () => new InvestigationGraph(filteredNodes, filteredEdges),
    [filteredNodes, filteredEdges],
  );

  const searchMatchedNodeIds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return null;
    const matches = new Set<string>();
    for (const n of filteredNodes) {
      if (
        n.name.toLowerCase().includes(q) ||
        n.aliases.some((a) => a.toLowerCase().includes(q)) ||
        n.tags.some((t) => t.name.toLowerCase().includes(q))
      ) {
        matches.add(n.id);
      }
    }
    return matches;
  }, [filteredNodes, searchQuery]);

  const nodeOptions = useMemo<SelectOption[]>(
    () =>
      filteredNodes.map((n) => ({
        value: n.id,
        label: `${n.name} (${formatCategoryLabel(n.entityType)})`,
      })),
    [filteredNodes],
  );

  const singleSelectedNode = useMemo(() => {
    if (!payload || selectedNodeIds.size !== 1) return null;
    const id = Array.from(selectedNodeIds)[0]!;
    return payload.nodes.find((n) => n.id === id) ?? null;
  }, [payload, selectedNodeIds]);

  const selectedEdge = useMemo(() => {
    if (!payload || !selectedEdgeId) return null;
    return payload.edges.find((e) => e.id === selectedEdgeId) ?? null;
  }, [payload, selectedEdgeId]);

  const clearHighlight = () => {
    setHighlightedNodeIds(null);
    setHighlightedEdgeIds(null);
    setHighlightBanner(null);
    setPathResult(null);
  };

  const handleFindPath = () => {
    if (!pathSourceId || !pathTargetId) return;
    const res = findShortestPath(activeGraphInstance, pathSourceId, pathTargetId, {
      directed: pathDirected,
    });
    setPathResult(res);
    if (res.found) {
      setHighlightedNodeIds(new Set(res.nodeIds));
      setHighlightedEdgeIds(new Set(res.edgeIds));
      setHighlightBanner(`Shortest path found: ${res.distance} hop${res.distance === 1 ? '' : 's'}`);
    } else {
      setHighlightedNodeIds(null);
      setHighlightedEdgeIds(null);
      setHighlightBanner('No connecting path found between the selected entities under current filters.');
    }
  };

  const handleExpandNeighbors = (nodeId: string, hops: number) => {
    const multi = findMultiHopConnections(activeGraphInstance, nodeId, hops);
    const nodeSet = new Set([nodeId, ...multi.allReachableNodeIds]);
    setHighlightedNodeIds(nodeSet);
    setHighlightedEdgeIds(new Set(multi.edgeIds));
    setHighlightBanner(
      `${hops}-hop neighborhood: ${multi.allReachableNodeIds.length} connected entit${multi.allReachableNodeIds.length === 1 ? 'y' : 'ies'}`,
    );
  };

  const handleTogglePin = async (node: EntitySummary) => {
    const curPos = positions[node.id];
    const nextPinned = !(curPos?.pinned ?? node.pinned);
    setPositions((prev) => ({
      ...prev,
      [node.id]: {
        x: curPos?.x ?? 400,
        y: curPos?.y ?? 300,
        pinned: nextPinned,
      },
    }));
    setLayoutDirty(true);
    try {
      await api.entities.update(investigationId, node.id, {
        pinned: nextPinned,
        graphX: curPos?.x ?? node.graphX ?? 400,
        graphY: curPos?.y ?? node.graphY ?? 300,
      });
      await loadGraph(false);
      pushToast({
        tone: 'info',
        title: nextPinned ? 'Node pinned' : 'Node unpinned',
        description: node.name,
      });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Pin update failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to update pin state.',
      });
    }
  };

  const handleSaveLayout = async () => {
    if (!payload) return;
    const entries = Object.entries(positions)
      .filter(([id]) => payload.nodes.some((n) => n.id === id))
      .map(([entityId, pos]) => ({
        entityId,
        graphX: pos.x,
        graphY: pos.y,
        pinned: pos.pinned,
      }));
    if (entries.length === 0) return;

    setSavingLayout(true);
    try {
      const res = await api.graph.saveLayout(investigationId, { positions: entries });
      setLayoutDirty(false);
      pushToast({
        tone: 'success',
        title: 'Graph layout saved',
        description: `Persisted coordinates for ${res.updatedCount} entity node(s).`,
      });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Layout save failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to save positions.',
      });
    } finally {
      setSavingLayout(false);
    }
  };

  const handleRecomputeForceLayout = () => {
    if (!payload) return;
    const mergedNodes = payload.nodes.map((n) => ({
      ...n,
      pinned: positions[n.id]?.pinned ?? n.pinned,
      graphX: positions[n.id]?.x ?? n.graphX,
      graphY: positions[n.id]?.y ?? n.graphY,
    }));
    runWorkerCompute(mergedNodes, payload.edges, true);
    setLayoutDirty(true);
  };

  const handleDeleteEntity = async () => {
    if (!deletingNode) return;
    setBusyDelete(true);
    try {
      await api.entities.remove(investigationId, deletingNode.id);
      setDeletingNode(null);
      setSelectedNodeIds(new Set());
      clearHighlight();
      await loadGraph(false);
      onGraphMutated?.();
      pushToast({ tone: 'warning', title: 'Entity removed from graph' });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Delete failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to delete entity.',
      });
    } finally {
      setBusyDelete(false);
    }
  };

  const handleDeleteEdge = async () => {
    if (!deletingEdge) return;
    setBusyDelete(true);
    try {
      await api.graph.deleteRelationship(investigationId, deletingEdge.id);
      setDeletingEdge(null);
      setSelectedEdgeId(null);
      clearHighlight();
      await loadGraph(false);
      onGraphMutated?.();
      pushToast({ tone: 'warning', title: 'Relationship deleted' });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Delete failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to delete relationship.',
      });
    } finally {
      setBusyDelete(false);
    }
  };

  const entityNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const n of payload?.nodes ?? []) map.set(n.id, n.name);
    return map;
  }, [payload]);

  if (loading && !payload) {
    return <Panel><p className="text-xs text-[#738096]">Loading relationship graph…</p></Panel>;
  }

  if (error || !payload) {
    return (
      <Panel>
        <p className="text-xs text-[#F39AA2]">{error ?? 'Unable to load graph.'}</p>
      </Panel>
    );
  }

  const selectedArray = Array.from(selectedNodeIds);

  return (
    <div className="space-y-3">
      {/* Graph Action Toolbar */}
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
            <div className="relative w-64 max-w-full">
              <Search className="h-3.5 w-3.5 text-[#667387] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search nodes, aliases, tags…"
                className="pl-8 h-8 text-xs"
              />
            </div>

            <Button
              variant={showFilters ? 'primary' : 'secondary'}
              size="sm"
              leftIcon={<Filter className="h-3.5 w-3.5" />}
              onClick={() => setShowFilters((p) => !p)}
            >
              Filters
            </Button>
            <Button
              variant={showPathFinder ? 'primary' : 'secondary'}
              size="sm"
              leftIcon={<Route className="h-3.5 w-3.5" />}
              onClick={() => setShowPathFinder((p) => !p)}
            >
              Find Path
            </Button>
            <Button
              variant={showAnalytics ? 'primary' : 'secondary'}
              size="sm"
              leftIcon={<Activity className="h-3.5 w-3.5" />}
              onClick={() => setShowAnalytics((p) => !p)}
            >
              Analytics
            </Button>

            {selectedNodeIds.size > 0 && (
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<EyeOff className="h-3.5 w-3.5" />}
                onClick={() => {
                  setHiddenNodeIds((prev) => new Set([...prev, ...selectedNodeIds]));
                  setSelectedNodeIds(new Set());
                }}
              >
                Hide ({selectedNodeIds.size})
              </Button>
            )}

            {selectedNodeIds.size === 2 && (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Link2 className="h-3.5 w-3.5" />}
                onClick={() => {
                  setEditingRel(null);
                  setRelDefaultSource(selectedArray[0]);
                  setRelDefaultTarget(selectedArray[1]);
                  setRelModalOpen(true);
                }}
              >
                Connect Selected
              </Button>
            )}

            {hiddenNodeIds.size > 0 && (
              <Button
                variant="ghost"
                size="sm"
                leftIcon={<Eye className="h-3.5 w-3.5" />}
                onClick={() => setHiddenNodeIds(new Set())}
              >
                Show Hidden ({hiddenNodeIds.size})
              </Button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              loading={workerBusy}
              leftIcon={<Cpu className="h-3.5 w-3.5" />}
              onClick={handleRecomputeForceLayout}
            >
              Auto-Layout
            </Button>
            <Button
              variant={layoutDirty ? 'primary' : 'secondary'}
              size="sm"
              loading={savingLayout}
              disabled={payload.nodes.length === 0}
              leftIcon={<Save className="h-3.5 w-3.5" />}
              onClick={() => void handleSaveLayout()}
            >
              Save Layout
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={payload.nodes.length < 2}
              leftIcon={<GitBranch className="h-3.5 w-3.5" />}
              onClick={() => {
                setEditingRel(null);
                setRelDefaultSource(singleSelectedNode?.id);
                setRelDefaultTarget(undefined);
                setRelModalOpen(true);
              }}
            >
              Add Link
            </Button>
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={() => {
                setEditingEntity(null);
                setEntityModalOpen(true);
              }}
            >
              Add Node
            </Button>
          </div>
        </div>

        {/* Collapsible Type Filter Bar */}
        {showFilters && (
          <div className="mt-3 pt-3 border-t border-[#1C2330] space-y-2.5">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#647084]">
                  Node Types
                </span>
                <button
                  type="button"
                  onClick={() => setActiveNodeTypes(new Set(ENTITY_TYPES))}
                  className="text-[11px] text-[#8CB2F8] hover:underline cursor-pointer"
                >
                  Reset All
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ENTITY_TYPES.map((type) => {
                  const active = activeNodeTypes.has(type);
                  const vis = ENTITY_VISUALS[type];
                  return (
                    <button
                      key={type}
                      type="button"
                      onClick={() =>
                        setActiveNodeTypes((prev) => {
                          const next = new Set(prev);
                          if (next.has(type)) next.delete(type);
                          else next.add(type);
                          return next;
                        })
                      }
                      className={`inline-flex items-center gap-1.5 rounded-[4px] border px-2 py-1 text-[11px] cursor-pointer transition-colors ${
                        active
                          ? 'border-[#2D3B54] bg-[#141B29] text-[#E6EAF0]'
                          : 'border-[#1B2230] bg-[#0B0E13] text-[#5D697D]'
                      }`}
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: active ? vis.color : '#394356' }}
                      />
                      <span>{vis.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#647084]">
                  Edge Types
                </span>
                <button
                  type="button"
                  onClick={() => setActiveEdgeTypes(new Set(RELATIONSHIP_TYPES))}
                  className="text-[11px] text-[#8CB2F8] hover:underline cursor-pointer"
                >
                  Reset All
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {RELATIONSHIP_TYPES.map((type) => {
                  const active = activeEdgeTypes.has(type);
                  return (
                    <button
                      key={type}
                      type="button"
                      onClick={() =>
                        setActiveEdgeTypes((prev) => {
                          const next = new Set(prev);
                          if (next.has(type)) next.delete(type);
                          else next.add(type);
                          return next;
                        })
                      }
                      className={`rounded-[4px] border px-2 py-0.5 font-mono text-[10px] cursor-pointer transition-colors ${
                        active
                          ? 'border-[#2D3B54] bg-[#141B29] text-[#D2DBE9]'
                          : 'border-[#1B2230] bg-[#0B0E13] text-[#59657A]'
                      }`}
                    >
                      {formatRelationshipLabel(type)}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Collapsible Shortest-Path Finder */}
        {showPathFinder && (
          <div className="mt-3 pt-3 border-t border-[#1C2330] space-y-2.5">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
              <div className="md:col-span-4">
                <Select
                  aria-label="Path source entity"
                  value={pathSourceId}
                  placeholder="Select source entity…"
                  options={nodeOptions}
                  onChange={setPathSourceId}
                />
              </div>
              <div className="md:col-span-4">
                <Select
                  aria-label="Path target entity"
                  value={pathTargetId}
                  placeholder="Select target entity…"
                  options={nodeOptions}
                  onChange={setPathTargetId}
                />
              </div>
              <div className="md:col-span-4 flex flex-wrap items-center gap-2.5">
                <Checkbox
                  checked={pathDirected}
                  onChange={setPathDirected}
                  label={<span className="text-xs text-[#9AA3B5]">Directed</span>}
                />
                <Button
                  variant="primary"
                  size="sm"
                  disabled={!pathSourceId || !pathTargetId}
                  onClick={handleFindPath}
                >
                  Discover Path
                </Button>
                {pathResult && (
                  <Button variant="ghost" size="xs" onClick={clearHighlight}>
                    Clear
                  </Button>
                )}
              </div>
            </div>

            {pathResult && (
              <div className="rounded-[5px] border border-[#222E42] bg-[#0B0E14] px-3 py-2 text-xs">
                {pathResult.found ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone="info" mono>
                      {pathResult.distance} HOP{pathResult.distance === 1 ? '' : 'S'}
                    </Badge>
                    {pathResult.nodeIds.map((nid, idx) => (
                      <span key={nid} className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedNodeIds(new Set([nid]));
                            setSelectedEdgeId(null);
                            setFocusNodeId(nid);
                          }}
                          className="font-medium text-[#E6EAF0] hover:text-[#8CB2F8] cursor-pointer"
                        >
                          {entityNameById.get(nid) ?? nid.slice(0, 8)}
                        </button>
                        {idx < pathResult.nodeIds.length - 1 && (
                          <span className="font-mono text-[10px] text-[#5B8DEF]">→</span>
                        )}
                      </span>
                    ))}
                  </div>
                ) : (
                  <span className="text-[#E8BC76]">
                    No path exists between these entities under the current traversal &amp; filter
                    settings.
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {highlightBanner && (
          <div className="mt-2.5 flex items-center justify-between gap-2 rounded-[5px] border border-[#5B8DEF]/35 bg-[#5B8DEF]/10 px-3 py-1.5 text-xs text-[#BDD4FB]">
            <span>{highlightBanner}</span>
            <button
              type="button"
              onClick={clearHighlight}
              className="text-[11px] hover:underline cursor-pointer"
            >
              Clear highlight
            </button>
          </div>
        )}
      </Panel>

      {/* Main Split View: Graph Canvas + Optional Analytics / Node or Edge Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div
          className={
            singleSelectedNode || selectedEdge || showAnalytics ? 'xl:col-span-8' : 'xl:col-span-12'
          }
        >
          {payload.nodes.length === 0 ? (
            <Panel>
              <EmptyState
                icon={<GitBranch className="h-5 w-5" />}
                title="No entities in this investigation graph"
                description="Add investigative entities (people, organizations, locations, devices, vessels, accounts) and connect them through evidence-backed typed relationships."
                action={
                  <Button
                    variant="primary"
                    size="sm"
                    leftIcon={<Plus className="h-3.5 w-3.5" />}
                    onClick={() => {
                      setEditingEntity(null);
                      setEntityModalOpen(true);
                    }}
                  >
                    Add First Entity Node
                  </Button>
                }
              />
            </Panel>
          ) : (
            <div className="h-[620px]">
              <GraphCanvas
                nodes={filteredNodes}
                edges={filteredEdges}
                positions={positions}
                selectedNodeIds={selectedNodeIds}
                selectedEdgeId={selectedEdgeId}
                highlightedNodeIds={highlightedNodeIds}
                highlightedEdgeIds={highlightedEdgeIds}
                searchMatchedNodeIds={searchMatchedNodeIds}
                focusNodeId={focusNodeId}
                layoutRevision={layoutRevision}
                onSelectNode={(nodeId, additive) => {
                  setContextMenu(null);
                  setSelectedEdgeId(null);
                  setSelectedNodeIds((prev) => {
                    if (!additive) return new Set([nodeId]);
                    const next = new Set(prev);
                    if (next.has(nodeId)) next.delete(nodeId);
                    else next.add(nodeId);
                    return next;
                  });
                }}
                onNodeContextMenu={(nodeId, x, y) => {
                  setSelectedEdgeId(null);
                  setSelectedNodeIds(new Set([nodeId]));
                  setContextMenu({ kind: 'node', id: nodeId, x, y });
                }}
                onEdgeContextMenu={(edgeId, x, y) => {
                  setSelectedNodeIds(new Set());
                  setSelectedEdgeId(edgeId);
                  setContextMenu({ kind: 'edge', id: edgeId, x, y });
                }}
                onSelectEdge={(edgeId) => {
                  setSelectedNodeIds(new Set());
                  setSelectedEdgeId(edgeId);
                }}
                onClearSelection={() => {
                  setSelectedNodeIds(new Set());
                  setSelectedEdgeId(null);
                }}
                onNodeMove={(nodeId, x, y) => {
                  setPositions((prev) => ({
                    ...prev,
                    [nodeId]: { x, y, pinned: prev[nodeId]?.pinned ?? false },
                  }));
                  setLayoutDirty(true);
                }}
              />
            </div>
          )}
        </div>

        {/* Dedicated Node Inspector / Edge Inspector / Analytics Drawer */}
        {(singleSelectedNode || selectedEdge || showAnalytics) && (
          <div className="xl:col-span-4 space-y-4">
            {singleSelectedNode && (
              <Panel
                title={singleSelectedNode.name}
                subtitle={`${formatCategoryLabel(singleSelectedNode.entityType)} · Degree ${singleSelectedNode.degree} · ${singleSelectedNode.linkedEvidenceCount} linked evidence`}
                actions={
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-label="Close node inspector"
                    onClick={() => setSelectedNodeIds(new Set())}
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                }
              >
                <div className="space-y-3.5">
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      variant="secondary"
                      size="xs"
                      leftIcon={
                        (positions[singleSelectedNode.id]?.pinned ?? singleSelectedNode.pinned) ? (
                          <PinOff className="h-3.5 w-3.5" />
                        ) : (
                          <Pin className="h-3.5 w-3.5" />
                        )
                      }
                      onClick={() => void handleTogglePin(singleSelectedNode)}
                    >
                      {(positions[singleSelectedNode.id]?.pinned ?? singleSelectedNode.pinned)
                        ? 'Unpin'
                        : 'Pin'}
                    </Button>
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() => handleExpandNeighbors(singleSelectedNode.id, 1)}
                    >
                      1-Hop
                    </Button>
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() => handleExpandNeighbors(singleSelectedNode.id, 2)}
                    >
                      2-Hop
                    </Button>
                    <Button
                      variant="secondary"
                      size="xs"
                      leftIcon={<Link2 className="h-3.5 w-3.5" />}
                      disabled={payload.nodes.length < 2}
                      onClick={() => {
                        setEditingRel(null);
                        setRelDefaultSource(singleSelectedNode.id);
                        setRelDefaultTarget(undefined);
                        setRelModalOpen(true);
                      }}
                    >
                      Connect
                    </Button>
                    <Button
                      variant="secondary"
                      size="xs"
                      leftIcon={<Edit3 className="h-3.5 w-3.5" />}
                      onClick={() => {
                        setEditingEntity(singleSelectedNode);
                        setEntityModalOpen(true);
                      }}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="danger"
                      size="xs"
                      leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                      onClick={() => setDeletingNode(singleSelectedNode)}
                    >
                      Delete
                    </Button>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <Badge tone="info" mono>
                      Conf: {singleSelectedNode.confidence}
                    </Badge>
                    <Badge tone="neutral" mono>
                      Rel: {singleSelectedNode.sourceReliability.replace('_', ' ')}
                    </Badge>
                  </div>

                  {singleSelectedNode.aliases.length > 0 && (
                    <div>
                      <p className="font-mono text-[10px] uppercase text-[#647084] mb-1">Aliases</p>
                      <div className="flex flex-wrap gap-1">
                        {singleSelectedNode.aliases.map((alias) => (
                          <Badge key={alias} tone="neutral">
                            {alias}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  )}

                  {singleSelectedNode.description && (
                    <p className="text-xs leading-relaxed text-[#C2CCDC] whitespace-pre-wrap">
                      {singleSelectedNode.description}
                    </p>
                  )}

                  {Object.keys(singleSelectedNode.attributes ?? {}).length > 0 && (
                    <dl className="rounded-[5px] border border-[#1B2230] bg-[#0B0E13] p-2.5 space-y-1.5 text-xs">
                      {Object.entries(singleSelectedNode.attributes).map(([k, v]) => (
                        <div key={k} className="flex justify-between gap-2">
                          <dt className="font-mono text-[11px] text-[#78859A]">{k}</dt>
                          <dd className="text-[#DCE2EC] text-right break-all">{String(v)}</dd>
                        </div>
                      ))}
                    </dl>
                  )}

                  <div>
                    <p className="font-mono text-[10px] uppercase text-[#647084] mb-1.5">
                      Incident Relationships
                    </p>
                    <div className="space-y-1.5 max-h-48 overflow-y-auto">
                      {payload.edges
                        .filter(
                          (e) =>
                            e.sourceEntityId === singleSelectedNode.id ||
                            e.targetEntityId === singleSelectedNode.id,
                        )
                        .map((e) => {
                          const otherName =
                            e.sourceEntityId === singleSelectedNode.id
                              ? e.targetEntityName
                              : e.sourceEntityName;
                          return (
                            <button
                              key={e.id}
                              type="button"
                              onClick={() => {
                                setSelectedNodeIds(new Set());
                                setSelectedEdgeId(e.id);
                              }}
                              className="w-full text-left rounded-[4px] border border-[#1D2433] bg-[#0B0E13] px-2.5 py-1.5 text-xs hover:border-[#5B8DEF]/50 cursor-pointer flex items-center justify-between gap-2"
                            >
                              <span className="font-mono text-[10px] text-[#8CB2F8]">
                                {formatRelationshipLabel(e.relationshipType)}
                              </span>
                              <span className="truncate text-[#D6DCE6]">{otherName}</span>
                            </button>
                          );
                        })}
                    </div>
                  </div>
                </div>
              </Panel>
            )}

            {selectedEdge && (
              <Panel
                title={formatRelationshipLabel(selectedEdge.relationshipType)}
                subtitle={`${selectedEdge.sourceEntityName} → ${selectedEdge.targetEntityName}`}
                actions={
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-label="Close edge inspector"
                    onClick={() => setSelectedEdgeId(null)}
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                }
              >
                <div className="space-y-3.5 text-xs">
                  <div className="flex flex-wrap gap-1.5">
                    <Badge tone="info" mono>
                      {selectedEdge.directionality}
                    </Badge>
                    <Badge
                      tone={
                        selectedEdge.assessmentStatus === 'confirmed' ||
                        selectedEdge.assessmentStatus === 'corroborated'
                          ? 'success'
                          : selectedEdge.assessmentStatus === 'disputed'
                            ? 'danger'
                            : 'warning'
                      }
                      mono
                    >
                      {selectedEdge.assessmentStatus}
                    </Badge>
                    <Badge tone="neutral" mono>
                      Conf: {selectedEdge.confidence}
                    </Badge>
                  </div>

                  {selectedEdge.description && (
                    <p className="leading-relaxed text-[#C2CCDC] whitespace-pre-wrap">
                      {selectedEdge.description}
                    </p>
                  )}

                  {selectedEdge.notes && (
                    <div className="rounded-[5px] border border-[#1A212E] bg-[#0B0E13] p-2.5 text-[#AEB9CB]">
                      {selectedEdge.notes}
                    </div>
                  )}

                  <div>
                    <p className="font-mono text-[10px] uppercase text-[#647084] mb-1.5">
                      Supporting Evidence ({selectedEdge.supportingEvidence.length})
                    </p>
                    {selectedEdge.supportingEvidence.length === 0 ? (
                      <p className="text-[11px] text-[#7D8A9F]">
                        No supporting evidence linked yet. Edit this relationship to cite evidence
                        records.
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {selectedEdge.supportingEvidence.map((ev) => (
                          <div
                            key={ev.id}
                            className="rounded-[4px] border border-[#1E2634] bg-[#0B0E13] px-2.5 py-1.5 flex items-center justify-between gap-2"
                          >
                            <span className="truncate text-[#E6EAF0]">{ev.title}</span>
                            <Badge tone="neutral" mono>
                              {formatCategoryLabel(ev.evidenceType)}
                            </Badge>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-[#1B2230]">
                    <Button
                      variant="secondary"
                      size="xs"
                      leftIcon={<Edit3 className="h-3.5 w-3.5" />}
                      onClick={() => {
                        setEditingRel(selectedEdge);
                        setRelModalOpen(true);
                      }}
                    >
                      Edit Relationship
                    </Button>
                    <Button
                      variant="danger"
                      size="xs"
                      leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                      onClick={() => setDeletingEdge(selectedEdge)}
                    >
                      Delete
                    </Button>
                  </div>
                </div>
              </Panel>
            )}

            {showAnalytics && (
              <Panel
                title="Graph Analytics (Web Worker)"
                subtitle={
                  workerBusy
                    ? workerStage
                    : analytics
                      ? `Computed in ${analytics.durationMs}ms · Density ${(analytics.density * 100).toFixed(1)}%`
                      : 'Structural graph metrics'
                }
              >
                {analytics ? (
                  <div className="space-y-4 text-xs">
                    <dl className="grid grid-cols-3 gap-2">
                      <div className="rounded-[4px] border border-[#1B2230] bg-[#0B0E13] px-2.5 py-2">
                        <dt className="font-mono text-[9.5px] uppercase text-[#647084]">Components</dt>
                        <dd className="font-mono text-base font-semibold text-[#E6EAF0] tabular-nums">
                          {analytics.componentCount}
                        </dd>
                      </div>
                      <div className="rounded-[4px] border border-[#1B2230] bg-[#0B0E13] px-2.5 py-2">
                        <dt className="font-mono text-[9.5px] uppercase text-[#647084]">Cycles</dt>
                        <dd className="font-mono text-base font-semibold text-[#E8BC76] tabular-nums">
                          {analytics.cycles.length}
                        </dd>
                      </div>
                      <div className="rounded-[4px] border border-[#1B2230] bg-[#0B0E13] px-2.5 py-2">
                        <dt className="font-mono text-[9.5px] uppercase text-[#647084]">Density</dt>
                        <dd className="font-mono text-base font-semibold text-[#8CB2F8] tabular-nums">
                          {analytics.density.toFixed(2)}
                        </dd>
                      </div>
                    </dl>

                    <div>
                      <p className="font-mono text-[10px] uppercase text-[#647084] mb-1.5">
                        Top Degree Centrality
                      </p>
                      <div className="space-y-1">
                        {analytics.degreeCentrality.slice(0, 5).map((entry) => (
                          <button
                            key={entry.nodeId}
                            type="button"
                            onClick={() => {
                              setSelectedNodeIds(new Set([entry.nodeId]));
                              setSelectedEdgeId(null);
                              setFocusNodeId(entry.nodeId);
                            }}
                            className="w-full flex items-center justify-between rounded-[4px] px-2 py-1 hover:bg-[#141A26] text-left cursor-pointer"
                          >
                            <span className="truncate text-[#D6DCE6]">
                              {entityNameById.get(entry.nodeId) ?? entry.nodeId.slice(0, 8)}
                            </span>
                            <span className="font-mono text-[11px] text-[#8CB2F8] tabular-nums">
                              deg {entry.totalDegree}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <p className="font-mono text-[10px] uppercase text-[#647084] mb-1.5">
                        Brandes Betweenness Centrality
                      </p>
                      {!analytics.betweennessCentrality.computed ? (
                        <p className="text-[11px] text-[#7D8A9F]">
                          {analytics.betweennessCentrality.skippedReason}
                        </p>
                      ) : (
                        <div className="space-y-1">
                          {analytics.betweennessCentrality.entries.slice(0, 5).map((entry) => (
                            <button
                              key={entry.nodeId}
                              type="button"
                              onClick={() => {
                                setSelectedNodeIds(new Set([entry.nodeId]));
                                setSelectedEdgeId(null);
                                setFocusNodeId(entry.nodeId);
                              }}
                              className="w-full flex items-center justify-between rounded-[4px] px-2 py-1 hover:bg-[#141A26] text-left cursor-pointer"
                            >
                              <span className="truncate text-[#D6DCE6]">
                                {entityNameById.get(entry.nodeId) ?? entry.nodeId.slice(0, 8)}
                              </span>
                              <span className="font-mono text-[11px] text-[#B3A8FA] tabular-nums">
                                {entry.score.toFixed(2)}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {analytics.cycles.length > 0 && (
                      <div>
                        <p className="font-mono text-[10px] uppercase text-[#647084] mb-1.5">
                          Detected Directed Cycles
                        </p>
                        <div className="space-y-1">
                          {analytics.cycles.slice(0, 4).map((cyc, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => {
                                setHighlightedNodeIds(new Set(cyc.nodeIds));
                                setHighlightedEdgeIds(new Set(cyc.edgeIds));
                                setHighlightBanner(`Highlighting directed cycle (${cyc.length} nodes)`);
                              }}
                              className="w-full text-left rounded-[4px] border border-[#2B2418] bg-[#14110B] px-2.5 py-1.5 text-[11px] text-[#EAC07D] hover:border-[#D99B43]/60 cursor-pointer truncate"
                            >
                              {cyc.nodeIds.map((id) => entityNameById.get(id) ?? id.slice(0, 6)).join(' → ')}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-[#738096]">Running graph analysis…</p>
                )}
              </Panel>
            )}
          </div>
        )}
      </div>

      {/* Modals */}
      <EntityFormModal
        open={entityModalOpen}
        onClose={() => setEntityModalOpen(false)}
        investigationId={investigationId}
        existing={editingEntity}
        onSaved={(saved) => {
          setSelectedNodeIds(new Set([saved.id]));
          setSelectedEdgeId(null);
          void loadGraph(false);
          onGraphMutated?.();
        }}
      />

      <RelationshipFormModal
        open={relModalOpen}
        onClose={() => setRelModalOpen(false)}
        investigationId={investigationId}
        nodes={payload.nodes}
        availableEvidence={payload.availableEvidence}
        defaultSourceId={relDefaultSource}
        defaultTargetId={relDefaultTarget}
        existing={editingRel}
        onSaved={(saved) => {
          setSelectedNodeIds(new Set());
          setSelectedEdgeId(saved.id);
          void loadGraph(false);
          onGraphMutated?.();
        }}
      />

      <ConfirmDialog
        open={Boolean(deletingNode)}
        onClose={() => setDeletingNode(null)}
        onConfirm={handleDeleteEntity}
        loading={busyDelete}
        title="Delete Entity Node"
        description="Deleting this entity also removes its directly connected relationship edges. The deletion is recorded in the audit log."
        confirmLabel="Delete Entity"
      />

      <ConfirmDialog
        open={Boolean(deletingEdge)}
        onClose={() => setDeletingEdge(null)}
        onConfirm={handleDeleteEdge}
        loading={busyDelete}
        title="Delete Relationship Edge"
        description="Removes this typed relationship from the investigation graph. Linked evidence items remain intact."
        confirmLabel="Delete Relationship"
      />

      {contextMenu && (() => {
        if (contextMenu.kind === 'node') {
          const targetNode = payload.nodes.find((n) => n.id === contextMenu.id);
          if (!targetNode) return null;
          const isPinned = Boolean(positions[targetNode.id]?.pinned);
          const items: ContextMenuItem[] = [
            {
              id: 'edit-node',
              label: 'Edit Entity Metadata',
              icon: <Edit3 className="h-3.5 w-3.5" />,
              onSelect: () => {
                setEditingEntity(targetNode);
                setEntityModalOpen(true);
              },
            },
            {
              id: 'expand-1hop',
              label: 'Highlight 1-Hop Neighbors',
              icon: <Link2 className="h-3.5 w-3.5" />,
              onSelect: () => handleExpandNeighbors(targetNode.id, 1),
            },
            {
              id: 'add-link',
              label: 'Create Relationship From Here',
              icon: <GitBranch className="h-3.5 w-3.5" />,
              onSelect: () => {
                setEditingRel(null);
                setRelDefaultSource(targetNode.id);
                setRelDefaultTarget(undefined);
                setRelModalOpen(true);
              },
            },
            {
              id: 'path-origin',
              label: 'Set as Shortest-Path Start',
              icon: <Route className="h-3.5 w-3.5" />,
              onSelect: () => {
                setPathSourceId(targetNode.id);
                setShowPathFinder(true);
              },
            },
            {
              id: 'toggle-pin',
              label: isPinned ? 'Unpin Position' : 'Pin Position',
              icon: isPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />,
              dividerBefore: true,
              onSelect: () => void handleTogglePin(targetNode),
            },
            {
              id: 'hide-node',
              label: 'Hide From Canvas',
              icon: <EyeOff className="h-3.5 w-3.5" />,
              onSelect: () => {
                setHiddenNodeIds((prev) => new Set(prev).add(targetNode.id));
                setSelectedNodeIds(new Set());
              },
            },
            {
              id: 'delete-node',
              label: 'Delete Entity Node',
              icon: <Trash2 className="h-3.5 w-3.5" />,
              tone: 'danger',
              dividerBefore: true,
              onSelect: () => setDeletingNode(targetNode),
            },
          ];
          return (
            <ContextMenu
              open
              x={contextMenu.x}
              y={contextMenu.y}
              title={targetNode.name}
              items={items}
              onClose={() => setContextMenu(null)}
            />
          );
        }

        const targetEdge = payload.edges.find((e) => e.id === contextMenu.id);
        if (!targetEdge) return null;
        const edgeItems: ContextMenuItem[] = [
          {
            id: 'edit-edge',
            label: 'Edit Relationship',
            icon: <Edit3 className="h-3.5 w-3.5" />,
            onSelect: () => {
              setEditingRel(targetEdge);
              setRelModalOpen(true);
            },
          },
          {
            id: 'delete-edge',
            label: 'Delete Relationship',
            icon: <Trash2 className="h-3.5 w-3.5" />,
            tone: 'danger',
            dividerBefore: true,
            onSelect: () => setDeletingEdge(targetEdge),
          },
        ];
        return (
          <ContextMenu
            open
            x={contextMenu.x}
            y={contextMenu.y}
            title={formatRelationshipLabel(targetEdge.relationshipType)}
            items={edgeItems}
            onClose={() => setContextMenu(null)}
          />
        );
      })()}
    </div>
  );
}
