import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { select } from 'd3-selection';
import { zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from 'd3-zoom';
import { Maximize, Minus, Plus } from 'lucide-react';
import type { LayoutPosition } from '@obscura/core';
import type { EntitySummary, RelationshipRecord } from '@obscura/shared';
import { placeLabels } from '../../lib/label-placement.js';
import { RELATION_LABELS } from '../../lib/labels.js';
import { ENTITY_VISUALS } from './graph-palette.js';

interface GraphCanvasProps {
  nodes: EntitySummary[];
  edges: RelationshipRecord[];
  positions: Record<string, LayoutPosition>;
  selectedNodeIds: ReadonlySet<string>;
  selectedEdgeId: string | null;
  highlightedNodeIds: ReadonlySet<string> | null;
  highlightedEdgeIds: ReadonlySet<string> | null;
  searchMatchedNodeIds: ReadonlySet<string> | null;
  /** Moves the camera to this node. A new object moves it again. */
  focus: { nodeId: string } | null;
  /** Goes up each time everything was laid out afresh, to fit it in view. */
  layoutRevision: number;
  onSelectNode: (nodeId: string, additive: boolean) => void;
  onSelectEdge: (edgeId: string) => void;
  onNodeContextMenu: (nodeId: string, x: number, y: number) => void;
  onEdgeContextMenu: (edgeId: string, x: number, y: number) => void;
  onClearSelection: () => void;
  onNodeMove: (nodeId: string, x: number, y: number) => void;
}

/** Text is never drawn smaller than this on screen, however far out the map is. */
const TEXT_PX = 13;
/** Above this many, only what is in view is drawn. */
const CULL_FROM = 120;

const radiusOf = (node: EntitySummary) => Math.min(28, 20 + Math.min(8, node.degree * 1.4));
const shorten = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

interface Line {
  path: string;
  /** Free length between the two circles. */
  length: number;
  angle: number;
  pointAt: (t: number) => { x: number; y: number };
}

function lineBetween(
  edge: RelationshipRecord,
  from: LayoutPosition,
  to: LayoutPosition,
  { index, total } = { index: 0, total: 1 },
): Line {
  const distance = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const ux = (to.x - from.x) / distance;
  const uy = (to.y - from.y) / distance;
  const gap = 31;
  const [x1, y1] = [from.x + ux * gap, from.y + uy * gap];
  const [x2, y2] = [to.x - ux * gap, to.y - uy * gap];
  // The bend must not depend on which end the connection starts from.
  const side = edge.sourceEntityId < edge.targetEntityId ? 1 : -1;
  const bend = (index - (total - 1) / 2) * 52 * side;
  const cx = (x1 + x2) / 2 - uy * bend;
  const cy = (y1 + y2) / 2 + ux * bend;
  const slope = (Math.atan2(uy, ux) * 180) / Math.PI;
  return {
    path: bend ? `M${x1} ${y1}Q${cx} ${cy} ${x2} ${y2}` : `M${x1} ${y1}L${x2} ${y2}`,
    length: distance - gap * 2,
    angle: slope > 90 || slope < -90 ? slope + 180 : slope,
    pointAt: (t) => ({
      x: (1 - t) ** 2 * x1 + 2 * (1 - t) * t * cx + t * t * x2,
      y: (1 - t) ** 2 * y1 + 2 * (1 - t) * t * cy + t * t * y2,
    }),
  };
}

/** The case drawn as a blueprint: white lines on blue, relation names set along their lines. */
export function GraphCanvas({
  nodes,
  edges,
  positions,
  selectedNodeIds,
  selectedEdgeId,
  highlightedNodeIds,
  highlightedEdgeIds,
  searchMatchedNodeIds,
  focus,
  layoutRevision,
  onSelectNode,
  onSelectEdge,
  onNodeContextMenu,
  onEdgeContextMenu,
  onClearSelection,
  onNodeMove,
}: GraphCanvasProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const dragRef = useRef<{ nodeId: string; x: number; y: number } | null>(null);
  const movedRef = useRef(false);
  const [transform, setTransform] = useState<ZoomTransform>(() => zoomIdentity);
  const [viewport, setViewport] = useState<{ width: number; height: number } | null>(null);
  const k = transform.k;

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const measure = () => {
      const { width, height } = svg.getBoundingClientRect();
      if (width > 0 && height > 0) setViewport({ width, height });
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(svg);

    const behavior = zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.2, 3.2])
      .filter((event: Event & { ctrlKey?: boolean; button?: number }) => {
        if ((event.target as Element | null)?.closest('[data-node]')) return event.type === 'wheel';
        return (!event.ctrlKey || event.type === 'wheel') && !event.button;
      })
      .on('zoom', (event: { transform: ZoomTransform }) => setTransform(event.transform));
    zoomRef.current = behavior;
    select(svg).call(behavior).on('dblclick.zoom', null);
    return () => {
      observer?.disconnect();
      select(svg).on('.zoom', null);
    };
  }, []);

  const moveCamera = useCallback((next: ZoomTransform) => {
    if (svgRef.current && zoomRef.current) {
      select(svgRef.current).call(zoomRef.current.transform, next);
    }
  }, []);

  const fittedCameraRef = useRef<ZoomTransform | null>(null);
  const fit = useCallback(() => {
    const placed = nodes.map((n) => positions[n.id]).filter((p) => p !== undefined);
    if (placed.length === 0 || !viewport) return;
    const xs = placed.map((p) => p.x);
    const ys = placed.map((p) => p.y);
    const [left, right] = [Math.min(...xs), Math.max(...xs)];
    const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
    const scale = Math.max(
      0.25,
      Math.min(
        1.3,
        // Names keep their size however small the map gets, so they need room in screen pixels.
        (viewport.width - 130) / (right - left + 60),
        (viewport.height - 110) / (bottom - top + 60),
      ),
    );
    const camera = zoomIdentity
      .translate(
        viewport.width / 2 - ((left + right) / 2) * scale,
        viewport.height / 2 - ((top + bottom) / 2 + 8) * scale,
      )
      .scale(scale);
    fittedCameraRef.current = camera;
    moveCamera(camera);
  }, [moveCamera, nodes, positions, viewport]);

  // Fit when there is something to show and after each fresh layout. When a panel opens beside the
  // map, fit again too, unless someone has moved or zoomed the map themselves.
  const fittedRef = useRef(-1);
  const fittedSizeRef = useRef(viewport);
  useEffect(() => {
    if (!viewport || nodes.length === 0 || !nodes.some((n) => positions[n.id])) return;
    const camera = fittedCameraRef.current;
    const untouched =
      camera?.x === transform.x && camera.y === transform.y && camera.k === transform.k;
    const resized = fittedSizeRef.current !== viewport;
    if (fittedRef.current === layoutRevision && !(resized && untouched)) return;
    fittedRef.current = layoutRevision;
    fittedSizeRef.current = viewport;
    fit();
  }, [fit, layoutRevision, nodes, positions, transform, viewport]);

  const focusedRef = useRef<object | null>(null);
  useEffect(() => {
    const at = focus && positions[focus.nodeId];
    if (!focus || !at || !viewport || focusedRef.current === focus) return;
    focusedRef.current = focus;
    const scale = Math.max(1, transform.k);
    moveCamera(
      zoomIdentity
        .translate(viewport.width / 2 - at.x * scale, viewport.height / 2 - at.y * scale)
        .scale(scale),
    );
  }, [focus, moveCamera, positions, transform.k, viewport]);

  // Two people can be connected more than once. Those lines are bent apart.
  const parallels = useMemo(() => {
    const groups = new Map<string, string[]>();
    for (const e of edges) {
      const key = [e.sourceEntityId, e.targetEntityId].sort().join('|');
      groups.set(key, [...(groups.get(key) ?? []), e.id]);
    }
    const result = new Map<string, { index: number; total: number }>();
    for (const ids of groups.values()) {
      ids.forEach((id, index) => result.set(id, { index, total: ids.length }));
    }
    return result;
  }, [edges]);

  const visibleNodes = useMemo(() => {
    if (nodes.length <= CULL_FROM || !viewport) return nodes;
    const pad = 160 / k;
    const left = -transform.x / k - pad;
    const top = -transform.y / k - pad;
    const right = (viewport.width - transform.x) / k + pad;
    const bottom = (viewport.height - transform.y) / k + pad;
    return nodes.filter((n) => {
      const p = positions[n.id];
      return p && p.x >= left && p.x <= right && p.y >= top && p.y <= bottom;
    });
  }, [k, nodes, positions, transform.x, transform.y, viewport]);

  const visibleEdges = useMemo(() => {
    if (nodes.length <= CULL_FROM) return edges;
    const ids = new Set(visibleNodes.map((n) => n.id));
    return edges.filter((e) => ids.has(e.sourceEntityId) || ids.has(e.targetEntityId));
  }, [edges, nodes.length, visibleNodes]);

  const spotlight = Boolean(highlightedNodeIds?.size || searchMatchedNodeIds?.size);
  const textSize = TEXT_PX / Math.min(1, k);
  const halo = {
    stroke: 'var(--c-ground)',
    strokeWidth: textSize * 0.4,
    strokeLinejoin: 'round' as const,
    paintOrder: 'stroke',
  };

  const isNodeLit = (id: string) =>
    selectedNodeIds.has(id) ||
    Boolean(searchMatchedNodeIds?.has(id)) ||
    Boolean(highlightedNodeIds?.has(id));
  const isEdgeLit = (e: RelationshipRecord) =>
    selectedEdgeId === e.id ||
    Boolean(highlightedEdgeIds?.has(e.id)) ||
    selectedNodeIds.has(e.sourceEntityId) ||
    selectedNodeIds.has(e.targetEntityId);

  const lines = useMemo(() => {
    const result = new Map<string, Line>();
    for (const edge of visibleEdges) {
      const from = positions[edge.sourceEntityId];
      const to = positions[edge.targetEntityId];
      if (from && to) result.set(edge.id, lineBetween(edge, from, to, parallels.get(edge.id)));
    }
    return result;
  }, [parallels, positions, visibleEdges]);

  const labels = useMemo(() => {
    const discs = visibleNodes.flatMap((n) => {
      const p = positions[n.id];
      return p ? [{ x: p.x, y: p.y, r: radiusOf(n) + 2 }] : [];
    });
    const names = [...visibleNodes]
      .sort((a, b) => Number(isNodeLit(b.id)) - Number(isNodeLit(a.id)) || b.degree - a.degree)
      .flatMap((n) => {
        const p = positions[n.id];
        if (!p) return [];
        const lit = isNodeLit(n.id);
        const below = radiusOf(n) + textSize * 0.85;
        return {
          id: n.id,
          text: lit ? n.name : shorten(n.name, 24),
          size: textSize,
          force: selectedNodeIds.has(n.id),
          spots: [
            { x: p.x, y: p.y + below, angle: 0 },
            { x: p.x, y: p.y - below, angle: 0 },
          ],
        };
      });
    const relations = [...visibleEdges]
      .filter((e) => !spotlight || isEdgeLit(e))
      .sort((a, b) => Number(isEdgeLit(b)) - Number(isEdgeLit(a)))
      .flatMap((e) => {
        const line = lines.get(e.id);
        const text = RELATION_LABELS[e.relationshipType];
        if (!line) return [];
        const chosen = selectedEdgeId === e.id;
        if (!chosen && line.length < text.length * textSize * 0.54 + 24) return [];
        return {
          id: e.id,
          text,
          size: textSize,
          force: chosen,
          spots: [0.5, 0.38, 0.62, 0.28, 0.72].map((t) => ({
            ...line.pointAt(t),
            angle: line.angle,
          })),
        };
      });
    return placeLabels([...names, ...relations], discs);
    // isNodeLit and isEdgeLit only read the values listed here.
  }, [
    highlightedEdgeIds,
    highlightedNodeIds,
    lines,
    positions,
    searchMatchedNodeIds,
    selectedEdgeId,
    selectedNodeIds,
    spotlight,
    textSize,
    visibleEdges,
    visibleNodes,
  ]);

  const zoomBy = (factor: number) => {
    if (svgRef.current && zoomRef.current) {
      select(svgRef.current).call(zoomRef.current.scaleBy, factor);
    }
  };
  const cameraButton =
    'flex h-9 w-9 items-center justify-center rounded-md border border-edge bg-ground text-ink transition-colors hover:bg-raised';

  return (
    <div className="print-blue print-grid relative h-full w-full overflow-hidden rounded-lg text-ink select-none">
      <svg
        ref={svgRef}
        aria-label={`Map of ${nodes.length} people and things and ${edges.length} connections`}
        role="group"
        className="h-full w-full cursor-grab touch-none active:cursor-grabbing"
        onClick={(e) => {
          if (e.target === svgRef.current) onClearSelection();
        }}
        onPointerMove={(e) => {
          const drag = dragRef.current;
          if (!drag || !svgRef.current) return;
          if (!movedRef.current && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
          movedRef.current = true;
          const rect = svgRef.current.getBoundingClientRect();
          onNodeMove(
            drag.nodeId,
            Math.round((e.clientX - rect.left - transform.x) / k),
            Math.round((e.clientY - rect.top - transform.y) / k),
          );
        }}
        onPointerUp={() => {
          dragRef.current = null;
        }}
        onPointerCancel={() => {
          dragRef.current = null;
        }}
      >
        <defs>
          {(['edge', 'ink', 'bad'] as const).map((tone) => (
            <marker
              key={tone}
              id={`map-arrow-${tone}`}
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M1 1.5L9 5L1 8.5" fill="none" stroke={`var(--c-${tone})`} strokeWidth="1.6" />
            </marker>
          ))}
        </defs>

        <g transform={`translate(${transform.x} ${transform.y}) scale(${k})`}>
          {visibleEdges.map((edge) => {
            const line = lines.get(edge.id);
            if (!line) return null;
            const isSelected = selectedEdgeId === edge.id;
            const isLit = isEdgeLit(edge);
            const dimmed = spotlight && !isSelected && !highlightedEdgeIds?.has(edge.id);
            const spot = labels.get(edge.id);
            const tone = edge.relationshipType === 'CONTRADICTS' ? 'bad' : isLit ? 'ink' : 'edge';
            const unbacked =
              edge.supportingEvidenceIds.length === 0 ||
              edge.relationshipType === 'POSSIBLY_RELATED_TO' ||
              edge.assessmentStatus === 'unverified';
            const arrow = `url(#map-arrow-${tone})`;
            const label = RELATION_LABELS[edge.relationshipType];

            return (
              <g
                key={edge.id}
                opacity={dimmed ? 0.25 : 1}
                className="cursor-pointer"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectEdge(edge.id);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  onEdgeContextMenu(edge.id, e.clientX, e.clientY);
                }}
              >
                <title>
                  {`${edge.sourceEntityName} ${label} ${edge.targetEntityName}`}
                </title>
                <path d={line.path} fill="none" stroke="transparent" strokeWidth={18 / Math.min(1, k)} />
                <path
                  d={line.path}
                  fill="none"
                  stroke={`var(--c-${tone})`}
                  strokeWidth={(isSelected ? 3 : isLit ? 2 : 1.4) / Math.min(1, k)}
                  strokeDasharray={unbacked ? '6 5' : undefined}
                  markerEnd={edge.directionality === 'undirected' ? undefined : arrow}
                  markerStart={edge.directionality === 'bidirectional' ? arrow : undefined}
                />
                {spot && (
                  <text
                    transform={`translate(${spot.x} ${spot.y}) rotate(${spot.angle})`}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={textSize}
                    fontWeight={isSelected ? 700 : 400}
                    fill={isLit ? 'var(--c-ink)' : 'var(--c-soft)'}
                    {...halo}
                  >
                    {label}
                  </text>
                )}
              </g>
            );
          })}

          {visibleNodes.map((node) => {
            const at = positions[node.id];
            if (!at) return null;
            const { icon: Icon, label } = ENTITY_VISUALS[node.entityType] ?? ENTITY_VISUALS.person;
            const isSelected = selectedNodeIds.has(node.id);
            const isMatch = Boolean(searchMatchedNodeIds?.has(node.id));
            const isLit = isNodeLit(node.id);
            const r = radiusOf(node);
            const spot = labels.get(node.id);
            return (
              <g
                key={node.id}
                data-node={node.id}
                role="button"
                tabIndex={0}
                aria-pressed={isSelected}
                aria-label={`${node.name}, ${label.toLowerCase()}, ${node.degree} connections`}
                transform={`translate(${at.x} ${at.y})`}
                opacity={spotlight && !isLit ? 0.3 : 1}
                className="cursor-pointer"
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.currentTarget.setPointerCapture?.(e.pointerId);
                  movedRef.current = false;
                  dragRef.current = { nodeId: node.id, x: e.clientX, y: e.clientY };
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  // Letting go after a drag is not a choice to open it.
                  if (!movedRef.current) onSelectNode(node.id, e.shiftKey);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectNode(node.id, e.shiftKey);
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  onNodeContextMenu(node.id, e.clientX, e.clientY);
                }}
              >
                {isMatch && !isSelected && (
                  <circle r={r + 6} fill="none" stroke="var(--c-warn)" strokeWidth="2.5" />
                )}
                <circle
                  r={r}
                  fill={isSelected ? 'var(--c-ink)' : 'var(--c-ground)'}
                  stroke="var(--c-ink)"
                  strokeWidth="1.8"
                />
                <Icon
                  aria-hidden="true"
                  x={-9}
                  y={-9}
                  width={18}
                  height={18}
                  color={isSelected ? 'var(--c-ground)' : 'var(--c-ink)'}
                />
                {at.pinned && (
                  <circle
                    cx={r * 0.74}
                    cy={-r * 0.74}
                    r="4.5"
                    fill="var(--c-soft)"
                    stroke="var(--c-ground)"
                    strokeWidth="2"
                  >
                    <title>Held in place</title>
                  </circle>
                )}
                {spot && (
                  <text
                    y={spot.y - at.y}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={textSize}
                    fontWeight={isLit ? 700 : 500}
                    fill="var(--c-ink)"
                    {...halo}
                  >
                    {isLit ? node.name : shorten(node.name, 24)}
                  </text>
                )}
              </g>
            );
          })}
        </g>
      </svg>

      <div className="absolute top-3 right-3 flex flex-col gap-1.5">
        <button type="button" className={cameraButton} aria-label="Closer" onClick={() => zoomBy(1.3)}>
          <Plus className="h-4 w-4" />
        </button>
        <button
          type="button"
          className={cameraButton}
          aria-label="Further away"
          onClick={() => zoomBy(1 / 1.3)}
        >
          <Minus className="h-4 w-4" />
        </button>
        <button type="button" className={cameraButton} aria-label="Show everything" onClick={fit}>
          <Maximize className="h-4 w-4" />
        </button>
      </div>

      <div className="pointer-events-none absolute bottom-0 left-0 flex flex-wrap items-center gap-x-5 gap-y-1 rounded-tr-lg bg-ground px-4 py-2.5 text-xs text-soft">
        <span className="flex items-center gap-2">
          <span aria-hidden="true" className="w-7 border-t-2 border-edge" />
          Backed by evidence
        </span>
        <span className="flex items-center gap-2">
          <span aria-hidden="true" className="w-7 border-t-2 border-dashed border-edge" />
          Not backed or not checked
        </span>
      </div>
    </div>
  );
}
