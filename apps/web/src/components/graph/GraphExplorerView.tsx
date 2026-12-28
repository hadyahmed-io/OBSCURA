import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Eye,
  EyeOff,
  Lightbulb,
  Link2,
  ListFilter,
  Pencil,
  Pin,
  PinOff,
  Route,
  Save,
  Sparkles,
  Trash2,
  UserPlus,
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
  RELATIONSHIP_TYPES,
  type EntitySummary,
  type EntityType,
  type InvestigationGraphPayload,
  type RelationshipRecord,
  type RelationshipType,
} from '@obscura/shared';
import {
  Button,
  Checkbox,
  cn,
  ConfirmDialog,
  ContextMenu,
  EmptyState,
  Panel,
  Select,
  type ContextMenuItem,
} from '@obscura/ui';
import { api } from '../../api/client.js';
import { runGraphAnalysisInWorker, type GraphWorkerHandle } from '../../lib/graph-worker.js';
import { RELATION_LABELS } from '../../lib/labels.js';
import { errorText, notifyDone, notifyFailed } from '../../lib/notify.js';
import { plural } from '../../lib/presenters.js';
import { LoadError, LoadingLine } from '../CaseSection.js';
import { SearchBox } from '../RecordList.js';
import { EntityFormModal } from './EntityFormModal.js';
import { ENTITY_VISUALS } from './graph-palette.js';
import { GraphCanvas } from './GraphCanvas.js';
import { EdgePanel, InsightsPanel, NodePanel } from './GraphPanels.js';
import { RelationshipFormModal } from './RelationshipFormModal.js';
import { Reveal } from '../Reveal.js';

type Positions = Record<string, LayoutPosition>;
type Tool = 'show' | 'path' | null;

const LAYOUT = { width: 1100, height: 680 };

/** Keeps every node where it is, and puts new ones beside something they are connected to. */
function placeAdded(graph: InvestigationGraphPayload, current: Positions): Positions {
  const next: Positions = {};
  graph.nodes.forEach((node, i) => {
    const known = current[node.id];
    if (known) {
      next[node.id] = known;
    } else if (node.graphX !== null && node.graphY !== null) {
      next[node.id] = { x: node.graphX, y: node.graphY, pinned: node.pinned };
    } else {
      const edge = graph.edges.find(
        (e) => e.sourceEntityId === node.id || e.targetEntityId === node.id,
      );
      const beside =
        edge &&
        current[edge.sourceEntityId === node.id ? edge.targetEntityId : edge.sourceEntityId];
      const angle = i * 2.4;
      next[node.id] = {
        x: Math.round((beside?.x ?? LAYOUT.width / 2) + Math.cos(angle) * 150),
        y: Math.round((beside?.y ?? LAYOUT.height / 2) + Math.sin(angle) * 150),
        pinned: node.pinned,
      };
    }
  });
  return next;
}

function TypeToggles<T extends string>({
  title,
  all,
  active,
  labelOf,
  onChange,
}: {
  title: string;
  all: readonly T[];
  active: ReadonlySet<T>;
  labelOf: (value: T) => string;
  onChange: (next: Set<T>) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-semibold">{title}</legend>
      <div className="flex flex-wrap gap-x-5">
        {all.map((value) => (
          <Checkbox
            key={value}
            className="py-1"
            checked={active.has(value)}
            label={labelOf(value)}
            onChange={(on) => {
              const next = new Set(active);
              if (on) next.add(value);
              else next.delete(value);
              onChange(next);
            }}
          />
        ))}
      </div>
    </fieldset>
  );
}

export function GraphExplorerView({
  investigationId,
  initialFocusEntityId,
  initialConnectionId,
}: {
  investigationId: string;
  initialFocusEntityId?: string | null;
  initialConnectionId?: string | null;
}) {
  const workerRef = useRef<GraphWorkerHandle | null>(null);
  const [graph, setGraph] = useState<InvestigationGraphPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [positions, setPositions] = useState<Positions>({});
  const positionsRef = useRef(positions);
  positionsRef.current = positions;
  const [layoutRevision, setLayoutRevision] = useState(0);
  const [unsaved, setUnsaved] = useState(false);
  const [savingLayout, setSavingLayout] = useState(false);
  const [analytics, setAnalytics] = useState<GraphAnalyticsSummary | null>(null);
  const [working, setWorking] = useState(false);
  const [workFailed, setWorkFailed] = useState(false);

  const [selectedNodeIds, setSelectedNodeIds] = useState<Set<string>>(new Set());
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ nodeId: string } | null>(null);
  const [search, setSearch] = useState('');
  const [hiddenNodeIds, setHiddenNodeIds] = useState<Set<string>>(new Set());
  const [nodeTypes, setNodeTypes] = useState<Set<EntityType>>(() => new Set(ENTITY_TYPES));
  const [edgeTypes, setEdgeTypes] = useState<Set<RelationshipType>>(
    () => new Set(RELATIONSHIP_TYPES),
  );

  const [tool, setTool] = useState<Tool>(null);
  const [showInsights, setShowInsights] = useState(false);
  const [pathFrom, setPathFrom] = useState('');
  const [pathTo, setPathTo] = useState('');
  const [followArrows, setFollowArrows] = useState(false);
  const [path, setPath] = useState<ShortestPathResult | null>(null);
  const [lit, setLit] = useState<{
    nodes: Set<string>;
    edges: Set<string>;
    text: string;
  } | null>(null);

  const [menu, setMenu] = useState<{
    kind: 'node' | 'edge';
    id: string;
    x: number;
    y: number;
  } | null>(null);
  const [entityForm, setEntityForm] = useState<{ existing: EntitySummary | null } | null>(null);
  const [relationForm, setRelationForm] = useState<{
    existing: RelationshipRecord | null;
    from?: string;
    to?: string;
  } | null>(null);
  const [deleting, setDeleting] = useState<
    { kind: 'node'; node: EntitySummary } | { kind: 'edge'; edge: RelationshipRecord } | null
  >(null);
  const [busyDelete, setBusyDelete] = useState(false);
  const [allHeld, setAllHeld] = useState(false);

  const analyse = useCallback(
    (nodes: EntitySummary[], edges: RelationshipRecord[], layout: boolean) => {
      workerRef.current?.cancel();
      setWorking(true);
      setWorkFailed(false);
      const job = runGraphAnalysisInWorker({
        nodes,
        edges,
        computeLayout: layout,
        layoutOptions: LAYOUT,
      });
      workerRef.current = job;
      job.promise.then(
        (res) => {
          setAnalytics(res.analytics);
          if (res.layout) {
            setPositions(res.layout);
            setLayoutRevision((r) => r + 1);
          }
          setWorking(false);
        },
        () => {
          setWorking(false);
          setWorkFailed(true);
          // Without a layout nothing would be drawn, so fall back to a plain spread.
          if (layout) {
            setPositions((prev) => placeAdded({ nodes, edges } as InvestigationGraphPayload, prev));
          }
        },
      );
    },
    [],
  );

  const load = useCallback(async () => {
    try {
      const res = await api.graph.get(investigationId);
      setGraph(res);
      setError(null);
      const firstTime = Object.keys(positionsRef.current).length === 0;
      const neverPlaced = res.nodes.some((n) => n.graphX === null || n.graphY === null);
      if (firstTime && neverPlaced) {
        analyse(res.nodes, res.edges, true);
      } else {
        // What is on screen may be moved but not yet saved. A refresh must not move it back.
        setPositions((prev) => placeAdded(res, prev));
        analyse(res.nodes, res.edges, false);
      }
    } catch (err) {
      setError(errorText(err));
    }
  }, [analyse, investigationId]);

  useEffect(() => {
    void load();
    window.addEventListener('obscura:data-mutated', load);
    return () => {
      window.removeEventListener('obscura:data-mutated', load);
      workerRef.current?.cancel();
    };
  }, [load]);

  useEffect(() => {
    if (!initialFocusEntityId) return;
    setSelectedNodeIds(new Set([initialFocusEntityId]));
    setFocus({ nodeId: initialFocusEntityId });
  }, [initialFocusEntityId]);

  useEffect(() => {
    if (!initialConnectionId) return;
    setSelectedNodeIds(new Set());
    setSelectedEdgeId(initialConnectionId);
  }, [initialConnectionId]);

  const nodes = useMemo(
    () =>
      graph?.nodes.filter((n) => nodeTypes.has(n.entityType) && !hiddenNodeIds.has(n.id)) ?? [],
    [graph, hiddenNodeIds, nodeTypes],
  );
  const edges = useMemo(() => {
    const ids = new Set(nodes.map((n) => n.id));
    return (
      graph?.edges.filter(
        (e) =>
          edgeTypes.has(e.relationshipType) &&
          ids.has(e.sourceEntityId) &&
          ids.has(e.targetEntityId),
      ) ?? []
    );
  }, [edgeTypes, graph, nodes]);
  const traversal = useMemo(() => new InvestigationGraph(nodes, edges), [edges, nodes]);

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return null;
    return new Set(
      nodes
        .filter((n) =>
          [n.name, ...n.aliases, ...n.tags.map((t) => t.name)].some((text) =>
            text.toLowerCase().includes(q),
          ),
        )
        .map((n) => n.id),
    );
  }, [nodes, search]);

  const nodeOptions = useMemo(
    () =>
      nodes.map((n) => ({ value: n.id, label: n.name, hint: ENTITY_VISUALS[n.entityType]?.label })),
    [nodes],
  );

  if (!graph) {
    return error ? (
      <LoadError message={error} onRetry={() => void load()} />
    ) : (
      <LoadingLine>Drawing the map</LoadingLine>
    );
  }

  const nameOf = (id: string) => graph.nodes.find((n) => n.id === id)?.name ?? 'Unknown';
  const selectedIds = [...selectedNodeIds];
  const selectedNode =
    selectedIds.length === 1 ? graph.nodes.find((n) => n.id === selectedIds[0]) : undefined;
  const selectedEdge = graph.edges.find((e) => e.id === selectedEdgeId);
  const hiddenByType = nodeTypes.size < ENTITY_TYPES.length || edgeTypes.size < RELATIONSHIP_TYPES.length;

  const clearSelection = () => {
    setSelectedNodeIds(new Set());
    setSelectedEdgeId(null);
  };
  const selectEdge = (id: string) => {
    setSelectedNodeIds(new Set());
    setSelectedEdgeId(id);
  };
  const goTo = (id: string) => {
    setSelectedNodeIds(new Set([id]));
    setSelectedEdgeId(null);
    setFocus({ nodeId: id });
  };
  const clearLit = () => {
    setLit(null);
    setPath(null);
  };

  const findPath = () => {
    const found = findShortestPath(traversal, pathFrom, pathTo, { directed: followArrows });
    setPath(found);
    setLit(
      found.found
        ? {
            nodes: new Set(found.nodeIds),
            edges: new Set(found.edgeIds),
            text: `Shortest path, ${plural(found.distance, 'step')}`,
          }
        : null,
    );
  };

  const lightNeighbours = (id: string, steps: 1 | 2) => {
    const reach = findMultiHopConnections(traversal, id, steps);
    setPath(null);
    setLit({
      nodes: new Set([id, ...reach.allReachableNodeIds]),
      edges: new Set(reach.edgeIds),
      text: `${plural(reach.allReachableNodeIds.length, 'person or thing', 'people and things')} within ${plural(steps, 'step')} of ${nameOf(id)}`,
    });
  };

  const togglePin = async (node: EntitySummary) => {
    const before = positions[node.id] ?? { x: LAYOUT.width / 2, y: LAYOUT.height / 2, pinned: false };
    const after = { ...before, pinned: !before.pinned };
    setPositions((prev) => ({ ...prev, [node.id]: after }));
    try {
      await api.entities.update(investigationId, node.id, {
        pinned: after.pinned,
        graphX: after.x,
        graphY: after.y,
      });
    } catch (err) {
      setPositions((prev) => ({ ...prev, [node.id]: before }));
      notifyFailed(`${node.name} could not be changed`, err);
    }
  };

  const saveLayout = async () => {
    setSavingLayout(true);
    try {
      await api.graph.saveLayout(investigationId, {
        positions: graph.nodes
          .filter((n) => positions[n.id])
          .map((n) => {
            const at = positions[n.id]!;
            return { entityId: n.id, graphX: at.x, graphY: at.y, pinned: at.pinned };
          }),
      });
      setUnsaved(false);
      notifyDone('Layout saved');
    } catch (err) {
      notifyFailed('The layout was not saved', err);
    } finally {
      setSavingLayout(false);
    }
  };

  const tidyUp = () => {
    if (graph.nodes.every((n) => positions[n.id]?.pinned)) {
      setAllHeld(true);
      return;
    }
    analyse(
      graph.nodes.map((n) => ({
        ...n,
        pinned: positions[n.id]?.pinned ?? n.pinned,
        graphX: positions[n.id]?.x ?? n.graphX,
        graphY: positions[n.id]?.y ?? n.graphY,
      })),
      graph.edges,
      true,
    );
    setUnsaved(true);
  };

  const releaseAll = () => {
    const free = Object.fromEntries(
      Object.entries(positions).map(([id, at]) => [id, { ...at, pinned: false }]),
    );
    setAllHeld(false);
    setPositions(free);
    analyse(
      graph.nodes.map((n) => ({ ...n, pinned: false })),
      graph.edges,
      true,
    );
    setUnsaved(true);
  };

  const remove = async () => {
    if (!deleting) return;
    setBusyDelete(true);
    try {
      if (deleting.kind === 'node') await api.entities.remove(investigationId, deleting.node.id);
      else await api.graph.deleteRelationship(investigationId, deleting.edge.id);
      notifyDone(deleting.kind === 'node' ? `${deleting.node.name} deleted` : 'Connection deleted');
      setDeleting(null);
      clearSelection();
      clearLit();
      await load();
    } catch (err) {
      notifyFailed('Nothing was deleted', err);
    } finally {
      setBusyDelete(false);
    }
  };

  const hide = (ids: string[]) => {
    setHiddenNodeIds((prev) => new Set([...prev, ...ids]));
    clearSelection();
  };

  const nodeMenu = (node: EntitySummary): ContextMenuItem[] => {
    const pinned = Boolean(positions[node.id]?.pinned);
    return [
      {
        id: 'connect',
        label: 'Connect',
        icon: <Link2 className="h-4 w-4" />,
        disabled: graph.nodes.length < 2,
        onSelect: () => setRelationForm({ existing: null, from: node.id }),
      },
      {
        id: 'edit',
        label: 'Edit',
        icon: <Pencil className="h-4 w-4" />,
        onSelect: () => setEntityForm({ existing: node }),
      },
      {
        id: 'path',
        label: 'Find path from here',
        icon: <Route className="h-4 w-4" />,
        onSelect: () => {
          setPathFrom(node.id);
          setTool('path');
        },
      },
      {
        id: 'neighbours',
        label: 'Light up neighbours',
        icon: <Sparkles className="h-4 w-4" />,
        onSelect: () => lightNeighbours(node.id, 1),
      },
      {
        id: 'pin',
        label: pinned ? 'Let go' : 'Hold in place',
        icon: pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />,
        dividerBefore: true,
        onSelect: () => void togglePin(node),
      },
      {
        id: 'hide',
        label: 'Hide',
        icon: <EyeOff className="h-4 w-4" />,
        onSelect: () => hide([node.id]),
      },
      {
        id: 'delete',
        label: 'Delete',
        icon: <Trash2 className="h-4 w-4" />,
        tone: 'danger',
        dividerBefore: true,
        onSelect: () => setDeleting({ kind: 'node', node }),
      },
    ];
  };
  const edgeMenu = (edge: RelationshipRecord): ContextMenuItem[] => [
    {
      id: 'edit',
      label: 'Edit',
      icon: <Pencil className="h-4 w-4" />,
      onSelect: () => setRelationForm({ existing: edge }),
    },
    {
      id: 'delete',
      label: 'Delete',
      icon: <Trash2 className="h-4 w-4" />,
      tone: 'danger',
      dividerBefore: true,
      onSelect: () => setDeleting({ kind: 'edge', edge }),
    },
  ];
  const menuNode = menu?.kind === 'node' ? graph.nodes.find((n) => n.id === menu.id) : undefined;
  const menuEdge = menu?.kind === 'edge' ? graph.edges.find((e) => e.id === menu.id) : undefined;

  const dialogs = (
    <>
      <EntityFormModal
        open={Boolean(entityForm)}
        onClose={() => setEntityForm(null)}
        investigationId={investigationId}
        existing={entityForm?.existing}
        onSaved={(saved) => {
          setSelectedNodeIds(new Set([saved.id]));
          setSelectedEdgeId(null);
          void load();
        }}
      />
      <RelationshipFormModal
        open={Boolean(relationForm)}
        onClose={() => setRelationForm(null)}
        investigationId={investigationId}
        nodes={graph.nodes}
        availableEvidence={graph.availableEvidence}
        defaultSourceId={relationForm?.from}
        defaultTargetId={relationForm?.to}
        existing={relationForm?.existing}
        onSaved={(saved) => {
          selectEdge(saved.id);
          void load();
        }}
      />
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        loading={busyDelete}
        title={
          deleting?.kind === 'node' ? `Delete ${deleting.node.name}?` : 'Delete this connection?'
        }
        description={
          deleting?.kind === 'node'
            ? 'Every connection to it is deleted too. Evidence stays. This cannot be undone.'
            : 'The people and things it connects stay, and so does the evidence. This cannot be undone.'
        }
        confirmLabel="Delete"
      />
      <ConfirmDialog
        open={allHeld}
        onClose={() => setAllHeld(false)}
        onConfirm={releaseAll}
        title="Everything is held in place"
        description="Tidy up only moves what is not held. Let go of everything and arrange the map afresh? The old places stay saved until you choose Save layout."
        confirmLabel="Let go and tidy up"
      />
      {menu && (menuNode || menuEdge) && (
        <ContextMenu
          open
          x={menu.x}
          y={menu.y}
          title={menuNode?.name ?? RELATION_LABELS[menuEdge!.relationshipType]}
          items={menuNode ? nodeMenu(menuNode) : edgeMenu(menuEdge!)}
          onClose={() => setMenu(null)}
        />
      )}
    </>
  );

  if (graph.nodes.length === 0) {
    return (
      <Panel>
        <EmptyState
          icon={<UserPlus className="h-5 w-5" />}
          title="There is nothing to connect yet"
          description="Add at least two people, places or things. Then draw the connections between them."
          action={
            <Button variant="primary" onClick={() => setEntityForm({ existing: null })}>
              Add person or thing
            </Button>
          }
        />
        {dialogs}
      </Panel>
    );
  }

  const sidePanel = selectedNode ? (
    <NodePanel
      node={selectedNode}
      edges={graph.edges}
      pinned={Boolean(positions[selectedNode.id]?.pinned)}
      canConnect={graph.nodes.length > 1}
      onClose={clearSelection}
      onTogglePin={() => void togglePin(selectedNode)}
      onNeighbours={(steps) => lightNeighbours(selectedNode.id, steps)}
      onConnect={() => setRelationForm({ existing: null, from: selectedNode.id })}
      onEdit={() => setEntityForm({ existing: selectedNode })}
      onDelete={() => setDeleting({ kind: 'node', node: selectedNode })}
      onSelectEdge={selectEdge}
    />
  ) : selectedEdge ? (
    <EdgePanel
      edge={selectedEdge}
      onClose={clearSelection}
      onEdit={() => setRelationForm({ existing: selectedEdge })}
      onDelete={() => setDeleting({ kind: 'edge', edge: selectedEdge })}
    />
  ) : showInsights ? (
    <InsightsPanel
      analytics={analytics}
      failed={workFailed}
      nameOf={nameOf}
      onClose={() => setShowInsights(false)}
      onSelect={goTo}
      onLoop={(loop) => {
        setPath(null);
        setLit({
          nodes: new Set(loop.nodeIds),
          edges: new Set(loop.edgeIds),
          text: `Loop through ${plural(loop.length, 'record')}`,
        });
      }}
    />
  ) : null;

  const toolButton = (key: Exclude<Tool, null>, icon: typeof Route, label: string) => {
    const Icon = icon;
    return (
      <Button
        size="sm"
        aria-expanded={tool === key}
        className={cn(tool === key && 'bg-accent-wash')}
        leftIcon={<Icon className="h-4 w-4" />}
        onClick={() => setTool((prev) => (prev === key ? null : key))}
      >
        {label}
      </Button>
    );
  };

  return (
    <div className="space-y-3">
      {error && <LoadError message={error} onRetry={() => void load()} />}
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox
          className="w-full sm:w-56"
          label="Find on the map"
          value={search}
          onChange={setSearch}
        />
        {toolButton('path', Route, 'Find path')}
        {toolButton('show', ListFilter, hiddenByType ? 'Show (some off)' : 'Show')}
        <Button
          size="sm"
          aria-expanded={showInsights}
          className={cn(showInsights && 'bg-accent-wash')}
          leftIcon={<Lightbulb className="h-4 w-4" />}
          onClick={() => {
            setShowInsights((prev) => !prev || Boolean(selectedNode || selectedEdge));
            clearSelection();
          }}
        >
          Patterns
        </Button>
        <Button
          size="sm"
          loading={working}
          leftIcon={<Sparkles className="h-4 w-4" />}
          onClick={tidyUp}
        >
          Tidy up
        </Button>
        {unsaved && (
          <Button
            size="sm"
            loading={savingLayout}
            leftIcon={<Save className="h-4 w-4" />}
            onClick={() => void saveLayout()}
          >
            Save layout
          </Button>
        )}
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          <Button
            size="sm"
            disabled={graph.nodes.length < 2}
            leftIcon={<Link2 className="h-4 w-4" />}
            onClick={() =>
              setRelationForm({ existing: null, from: selectedIds[0], to: selectedIds[1] })
            }
          >
            Add connection
          </Button>
          <Button
            size="sm"
            variant="primary"
            leftIcon={<UserPlus className="h-4 w-4" />}
            onClick={() => setEntityForm({ existing: null })}
          >
            Add person or thing
          </Button>
        </div>
      </div>

      {tool === 'show' && (
        <div className="space-y-4 rounded-md bg-sunk p-4">
          <TypeToggles
            title="People and things"
            all={ENTITY_TYPES}
            active={nodeTypes}
            labelOf={(t) => ENTITY_VISUALS[t].label}
            onChange={setNodeTypes}
          />
          <TypeToggles
            title="Connections"
            all={RELATIONSHIP_TYPES}
            active={edgeTypes}
            labelOf={(t) => RELATION_LABELS[t]}
            onChange={setEdgeTypes}
          />
          {hiddenByType && (
            <Button
              size="xs"
              onClick={() => {
                setNodeTypes(new Set(ENTITY_TYPES));
                setEdgeTypes(new Set(RELATIONSHIP_TYPES));
              }}
            >
              Show everything
            </Button>
          )}
        </div>
      )}

      {tool === 'path' && (
        <form
          className="space-y-3 rounded-md bg-sunk p-4"
          onSubmit={(e) => {
            e.preventDefault();
            findPath();
          }}
        >
          <div className="flex flex-wrap items-center gap-3">
            <Select
              className="min-w-0 flex-[1_1_12rem]"
              aria-label="Path from"
              searchable
              placeholder="From"
              value={pathFrom}
              options={nodeOptions}
              onChange={setPathFrom}
            />
            <Select
              className="min-w-0 flex-[1_1_12rem]"
              aria-label="Path to"
              searchable
              placeholder="To"
              value={pathTo}
              options={nodeOptions}
              onChange={setPathTo}
            />
            <Checkbox checked={followArrows} onChange={setFollowArrows} label="Follow the arrows" />
            <Button type="submit" variant="primary" size="sm" disabled={!pathFrom || !pathTo}>
              Show path
            </Button>
          </div>
          {path && (
            <p role="status" className="text-sm">
              {path.found ? (
                path.nodeIds.map((id, i) => (
                  <span key={id}>
                    {i > 0 && <span className="text-soft"> to </span>}
                    <button
                      type="button"
                      onClick={() => goTo(id)}
                      className="font-semibold text-accent hover:underline"
                    >
                      {nameOf(id)}
                    </button>
                  </span>
                ))
              ) : (
                <>
                  Nothing on the map connects {nameOf(pathFrom)} with {nameOf(pathTo)}
                  {followArrows && ' when the arrows are followed'}.
                </>
              )}
            </p>
          )}
        </form>
      )}

      {(lit || matches || hiddenNodeIds.size > 0 || selectedIds.length > 1) && (
        <div role="status" className="flex flex-wrap items-center gap-2 text-xs text-soft">
          {lit && (
            <>
              {lit.text}
              <Button
                size="xs"
                variant="ghost"
                leftIcon={<X className="h-3.5 w-3.5" />}
                onClick={clearLit}
              >
                Clear
              </Button>
            </>
          )}
          {matches && <span>{matches.size === 0 ? 'Nothing found' : `${matches.size} found`}</span>}
          {selectedIds.length > 1 && (
            <>
              {selectedIds.length} chosen
              {selectedIds.length === 2 && (
                <Button
                  size="xs"
                  onClick={() =>
                    setRelationForm({ existing: null, from: selectedIds[0], to: selectedIds[1] })
                  }
                >
                  Connect these two
                </Button>
              )}
              <Button size="xs" onClick={() => hide(selectedIds)}>
                Hide
              </Button>
            </>
          )}
          {hiddenNodeIds.size > 0 && (
            <Button
              size="xs"
              leftIcon={<Eye className="h-3.5 w-3.5" />}
              onClick={() => setHiddenNodeIds(new Set())}
            >
              Show {hiddenNodeIds.size} hidden
            </Button>
          )}
        </div>
      )}

      <div
        className={cn(
          'grid items-start gap-4',
          sidePanel && 'lg:grid-cols-[minmax(0,1fr)_22rem]',
        )}
      >
        <div className="h-[clamp(360px,68dvh,860px)]">
          <GraphCanvas
            nodes={nodes}
            edges={edges}
            positions={positions}
            selectedNodeIds={selectedNodeIds}
            selectedEdgeId={selectedEdgeId}
            highlightedNodeIds={lit?.nodes ?? null}
            highlightedEdgeIds={lit?.edges ?? null}
            searchMatchedNodeIds={matches}
            focus={focus}
            layoutRevision={layoutRevision}
            onSelectNode={(id, additive) => {
              setSelectedEdgeId(null);
              setSelectedNodeIds((prev) => {
                if (!additive) return new Set([id]);
                const next = new Set(prev);
                if (!next.delete(id)) next.add(id);
                return next;
              });
            }}
            onSelectEdge={selectEdge}
            onNodeContextMenu={(id, x, y) => setMenu({ kind: 'node', id, x, y })}
            onEdgeContextMenu={(id, x, y) => setMenu({ kind: 'edge', id, x, y })}
            onClearSelection={clearSelection}
            onNodeMove={(id, x, y) => {
              setPositions((prev) => ({
                ...prev,
                [id]: { x, y, pinned: prev[id]?.pinned ?? false },
              }));
              setUnsaved(true);
            }}
          />
        </div>
        {sidePanel && (
          <Reveal
            id={selectedNode?.id ?? selectedEdge?.id ?? 'panel'}
            className="min-w-0 scroll-mt-4"
          >
            {sidePanel}
          </Reveal>
        )}
      </div>
      <p className="text-xs text-soft">
        Drag to move things around. Hold Shift to choose several. Being close together on the map
        means nothing by itself; only the lines do.
      </p>
      {dialogs}
    </div>
  );
}
