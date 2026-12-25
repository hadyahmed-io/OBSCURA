import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { select } from 'd3-selection';
import { zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from 'd3-zoom';
import { Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import type { LayoutPosition } from '@obscura/core';
import type { EntitySummary, RelationshipRecord } from '@obscura/shared';
import { Button } from '@obscura/ui';
import { edgeStrokeColor, ENTITY_VISUALS, formatRelationshipLabel } from './graph-palette.js';

interface GraphCanvasProps {
  nodes: EntitySummary[];
  edges: RelationshipRecord[];
  positions: Record<string, LayoutPosition>;
  selectedNodeIds: ReadonlySet<string>;
  selectedEdgeId: string | null;
  highlightedNodeIds?: ReadonlySet<string> | null;
  highlightedEdgeIds?: ReadonlySet<string> | null;
  searchMatchedNodeIds?: ReadonlySet<string> | null;
  focusNodeId?: string | null;
  layoutRevision?: number;
  onSelectNode: (nodeId: string, additive: boolean) => void;
  onSelectEdge: (edgeId: string) => void;
  onNodeContextMenu?: (nodeId: string, x: number, y: number) => void;
  onEdgeContextMenu?: (edgeId: string, x: number, y: number) => void;
  onClearSelection: () => void;
  onNodeMove: (nodeId: string, x: number, y: number) => void;
}

export function GraphCanvas({
  nodes,
  edges,
  positions,
  selectedNodeIds,
  selectedEdgeId,
  highlightedNodeIds,
  highlightedEdgeIds,
  searchMatchedNodeIds,
  focusNodeId,
  layoutRevision = 0,
  onSelectNode,
  onSelectEdge,
  onNodeContextMenu,
  onEdgeContextMenu,
  onClearSelection,
  onNodeMove,
}: GraphCanvasProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const zoomBehaviorRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const [transform, setTransform] = useState<ZoomTransform>(() => zoomIdentity);
  const [viewport, setViewport] = useState({ width: 960, height: 620 });

  const draggingRef = useRef<{
    nodeId: string;
    moved: boolean;
    startClientX: number;
    startClientY: number;
  } | null>(null);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const updateSize = () => {
      const rect = svgEl.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewport({ width: rect.width, height: rect.height });
      }
    };
    updateSize();

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateSize) : null;
    ro?.observe(svgEl);

    const behavior = zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.2, 3.2])
      .filter((event) => {
        if (draggingRef.current) return false;
        const target = event.target as Element | null;
        if (target?.closest('[data-graph-node="true"]')) return false;
        return !event.ctrlKey || event.type === 'wheel';
      })
      .on('zoom', (event) => {
        setTransform(event.transform);
      });

    zoomBehaviorRef.current = behavior;
    select(svgEl).call(behavior);

    return () => {
      ro?.disconnect();
      select(svgEl).on('.zoom', null);
    };
  }, []);

  const fitToView = useCallback(() => {
    const svgEl = svgRef.current;
    const behavior = zoomBehaviorRef.current;
    if (!svgEl || !behavior || nodes.length === 0) return;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (const node of nodes) {
      const p = positions[node.id];
      if (!p) continue;
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }

    if (!Number.isFinite(minX)) return;
    const padX = 110;
    const padY = 120;
    const usableHeight = Math.max(200, viewport.height - 44);
    const bw = Math.max(200, maxX - minX + padX * 2);
    const bh = Math.max(200, maxY - minY + padY * 2);
    const scale = Math.max(0.25, Math.min(1.25, Math.min(viewport.width / bw, usableHeight / bh)));
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;
    const next = zoomIdentity
      .translate(viewport.width / 2 - midX * scale, usableHeight / 2 - midY * scale)
      .scale(scale);

    select(svgEl).call(behavior.transform, next);
  }, [nodes, positions, viewport.height, viewport.width]);

  // Center camera on focusNodeId when triggered
  useEffect(() => {
    if (!focusNodeId || !svgRef.current || !zoomBehaviorRef.current) return;
    const p = positions[focusNodeId];
    if (!p) return;
    const scale = Math.max(1, transform.k);
    const next = zoomIdentity
      .translate(viewport.width / 2 - p.x * scale, viewport.height / 2 - p.y * scale)
      .scale(scale);
    select(svgRef.current).call(zoomBehaviorRef.current.transform, next);
  }, [focusNodeId]);

  // Fit on initial graph load
  const initialFitDoneRef = useRef(false);
  useEffect(() => {
    if (nodes.length > 0 && Object.keys(positions).length >= nodes.length && !initialFitDoneRef.current) {
      initialFitDoneRef.current = true;
      fitToView();
    }
    if (nodes.length === 0) {
      initialFitDoneRef.current = false;
    }
  }, [nodes.length, positions, fitToView]);

  // Re-fit smoothly whenever Auto-Layout completes
  useEffect(() => {
    if (layoutRevision > 0 && nodes.length > 0) {
      fitToView();
    }
  }, [layoutRevision]);

  const handleZoomBy = (factor: number) => {
    const svgEl = svgRef.current;
    const behavior = zoomBehaviorRef.current;
    if (!svgEl || !behavior) return;
    select(svgEl).call(behavior.scaleBy, factor);
  };

  // Compute curvature indices for parallel edges between same node pairs
  const edgeCurveMeta = useMemo(() => {
    const groups = new Map<string, string[]>();
    for (const e of edges) {
      const a = e.sourceEntityId < e.targetEntityId ? e.sourceEntityId : e.targetEntityId;
      const b = e.sourceEntityId < e.targetEntityId ? e.targetEntityId : e.sourceEntityId;
      const key = `${a}|${b}`;
      const list = groups.get(key) ?? [];
      list.push(e.id);
      groups.set(key, list);
    }
    const meta = new Map<string, { index: number; total: number }>();
    for (const list of groups.values()) {
      list.forEach((id, index) => meta.set(id, { index, total: list.length }));
    }
    return meta;
  }, [edges]);

  // Viewport culling when graph is large (> 120 nodes)
  const visibleNodeList = useMemo(() => {
    if (nodes.length <= 120) return nodes;
    const pad = 160 / Math.max(0.2, transform.k);
    const minX = -transform.x / transform.k - pad;
    const maxX = (viewport.width - transform.x) / transform.k + pad;
    const minY = -transform.y / transform.k - pad;
    const maxY = (viewport.height - transform.y) / transform.k + pad;
    return nodes.filter((n) => {
      const p = positions[n.id];
      if (!p) return false;
      return p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY;
    });
  }, [nodes, positions, transform, viewport]);

  const visibleNodeIdSet = useMemo(() => new Set(visibleNodeList.map((n) => n.id)), [visibleNodeList]);

  const visibleEdges = useMemo(() => {
    if (nodes.length <= 120) return edges;
    return edges.filter(
      (e) => visibleNodeIdSet.has(e.sourceEntityId) || visibleNodeIdSet.has(e.targetEntityId),
    );
  }, [edges, nodes.length, visibleNodeIdSet]);

  const hasActiveHighlight = Boolean(
    (highlightedNodeIds && highlightedNodeIds.size > 0) ||
      (searchMatchedNodeIds && searchMatchedNodeIds.size > 0),
  );

  return (
    <div className="relative h-full w-full overflow-hidden rounded-[8px] border border-[#253044] bg-[#0B0F16] select-none shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
      <svg
        ref={svgRef}
        className="h-full w-full cursor-grab active:cursor-grabbing"
        onClick={(e) => {
          if (e.target === svgRef.current) {
            onClearSelection();
          }
        }}
        onPointerMove={(e) => {
          const drag = draggingRef.current;
          if (!drag || !svgRef.current) return;
          const dist = Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY);
          if (dist > 3) drag.moved = true;
          const rect = svgRef.current.getBoundingClientRect();
          const gx = (e.clientX - rect.left - transform.x) / transform.k;
          const gy = (e.clientY - rect.top - transform.y) / transform.k;
          onNodeMove(drag.nodeId, Math.round(gx * 10) / 10, Math.round(gy * 10) / 10);
        }}
        onPointerUp={() => {
          draggingRef.current = null;
        }}
      >
        <defs>
          <pattern id="obscura-grid" width="26" height="26" patternUnits="userSpaceOnUse">
            <circle cx="1.5" cy="1.5" r="0.95" fill="#1D273A" />
          </pattern>
          <marker
            id="arrow-default"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#687891" />
          </marker>
          <marker
            id="arrow-highlight"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#5B8DEF" />
          </marker>
        </defs>

        <rect width="100%" height="100%" fill="url(#obscura-grid)" pointerEvents="none" />

        <g transform={`translate(${transform.x}, ${transform.y}) scale(${transform.k})`}>
          {/* Edges Layer */}
          {visibleEdges.map((edge) => {
            const p1 = positions[edge.sourceEntityId];
            const p2 = positions[edge.targetEntityId];
            if (!p1 || !p2) return null;

            const isSelected = selectedEdgeId === edge.id;
            const isHighlighted = Boolean(highlightedEdgeIds?.has(edge.id));
            const dimmed = hasActiveHighlight && !isHighlighted && !isSelected;

            const dx = p2.x - p1.x;
            const dy = p2.y - p1.y;
            const len = Math.hypot(dx, dy) || 1;
            const ux = dx / len;
            const uy = dy / len;

            const rPad = 27;
            const sx = p1.x + ux * rPad;
            const sy = p1.y + uy * rPad;
            const tx = p2.x - ux * rPad;
            const ty = p2.y - uy * rPad;

            const curve = edgeCurveMeta.get(edge.id) ?? { index: 0, total: 1 };
            const offsetAmt =
              curve.total > 1 ? (curve.index - (curve.total - 1) / 2) * 44 : 0;
            const mx = (sx + tx) / 2 - uy * offsetAmt;
            const my = (sy + ty) / 2 + ux * offsetAmt;

            const dPath =
              offsetAmt === 0
                ? `M ${sx} ${sy} L ${tx} ${ty}`
                : `M ${sx} ${sy} Q ${mx} ${my} ${tx} ${ty}`;

            const stroke = isSelected || isHighlighted ? '#6C9BF2' : edgeStrokeColor(edge.relationshipType);
            const hasEvidence = (edge.supportingEvidenceIds?.length ?? 0) > 0;
            const dashed =
              !hasEvidence ||
              edge.relationshipType === 'POSSIBLY_RELATED_TO' ||
              edge.assessmentStatus === 'unverified';
            const showEndArrow =
              edge.directionality === 'directed' || edge.directionality === 'bidirectional';
            const showStartArrow = edge.directionality === 'bidirectional';
            const markerId = isSelected || isHighlighted ? 'url(#arrow-highlight)' : 'url(#arrow-default)';

            const labelX = offsetAmt === 0 ? (sx + tx) / 2 : (sx + 2 * mx + tx) / 4;
            const labelY = offsetAmt === 0 ? (sy + ty) / 2 : (sy + 2 * my + ty) / 4;

            return (
              <g
                key={edge.id}
                opacity={dimmed ? 0.16 : 1}
                className="cursor-pointer"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectEdge(edge.id);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onEdgeContextMenu?.(edge.id, e.clientX, e.clientY);
                }}
              >
                {/* Wider invisible hit target */}
                <path d={dPath} fill="none" stroke="transparent" strokeWidth={14} />
                <path
                  d={dPath}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={isSelected || isHighlighted ? 2.4 : 1.5}
                  strokeDasharray={dashed ? '5 4' : undefined}
                  markerEnd={showEndArrow ? markerId : undefined}
                  markerStart={showStartArrow ? markerId : undefined}
                />
                {(transform.k >= 0.45 || isSelected || isHighlighted) && (
                  <g transform={`translate(${labelX}, ${labelY})`}>
                    <rect
                      x={-54}
                      y={-9}
                      width={108}
                      height={18}
                      rx={3}
                      fill={isSelected ? '#152238' : '#0B0E14'}
                      stroke={isSelected || isHighlighted ? '#5B8DEF' : '#1E2738'}
                      strokeWidth={0.9}
                    />
                    <text
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={8.5}
                      fontFamily="JetBrains Mono, monospace"
                      fill={isSelected || isHighlighted ? '#DCE8FF' : '#8C9AB0'}
                    >
                      {formatRelationshipLabel(edge.relationshipType).slice(0, 18)}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* Nodes Layer */}
          {visibleNodeList.map((node) => {
            const p = positions[node.id];
            if (!p) return null;

            const vis = ENTITY_VISUALS[node.entityType] ?? ENTITY_VISUALS.person;
            const isSelected = selectedNodeIds.has(node.id);
            const isHighlighted = Boolean(highlightedNodeIds?.has(node.id));
            const isSearchMatch = Boolean(searchMatchedNodeIds?.has(node.id));
            const dimmed = hasActiveHighlight && !isHighlighted && !isSearchMatch && !isSelected;
            const radius = Math.min(28, 20 + Math.min(8, node.degree * 1.4));

            return (
              <g
                key={node.id}
                data-graph-node="true"
                transform={`translate(${p.x}, ${p.y})`}
                opacity={dimmed ? 0.22 : 1}
                className="cursor-pointer"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
                  draggingRef.current = {
                    nodeId: node.id,
                    moved: false,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                  };
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (draggingRef.current?.moved) return;
                  onSelectNode(node.id, e.shiftKey);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onNodeContextMenu?.(node.id, e.clientX, e.clientY);
                }}
              >
                {(isSelected || isHighlighted || isSearchMatch) && (
                  <circle
                    r={radius + 5}
                    fill="none"
                    stroke={isSearchMatch ? '#D99B43' : '#5B8DEF'}
                    strokeWidth={1.6}
                    strokeDasharray={isSearchMatch && !isSelected ? '3 2' : undefined}
                  />
                )}

                <circle
                  r={radius}
                  fill={vis.bg}
                  stroke={isSelected ? '#8CB2F8' : vis.color}
                  strokeWidth={isSelected ? 2.2 : 1.5}
                />

                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={9.5}
                  fontWeight={600}
                  fontFamily="JetBrains Mono, monospace"
                  fill={vis.color}
                >
                  {vis.code}
                </text>

                {/* Pinned indicator dot */}
                {p.pinned && (
                  <circle
                    cx={radius * 0.72}
                    cy={-radius * 0.72}
                    r={4}
                    fill="#D99B43"
                    stroke="#090B0E"
                    strokeWidth={1.5}
                  />
                )}

                {/* Node label */}
                <text
                  y={radius + 14}
                  textAnchor="middle"
                  fontSize={11}
                  fontWeight={isSelected || isHighlighted ? 600 : 500}
                  fill={isSelected || isHighlighted ? '#F1F5FB' : '#CBD4E3'}
                >
                  {node.name.length > 24 ? `${node.name.slice(0, 23)}…` : node.name}
                </text>
              </g>
            );
          })}
        </g>
      </svg>

      {/* Camera Controls */}
      <div className="absolute top-3 right-3 flex items-center gap-1 rounded-[7px] border border-[#293447] bg-[#131924]/95 p-1 shadow-lg backdrop-blur-sm">
        <Button
          variant="ghost"
          size="xs"
          aria-label="Zoom in"
          onClick={() => handleZoomBy(1.25)}
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="xs"
          aria-label="Zoom out"
          onClick={() => handleZoomBy(0.8)}
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="xs"
          aria-label="Fit graph to view"
          onClick={fitToView}
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </Button>
        <span className="px-2 font-mono text-[10.5px] tabular-nums text-[#98A6BC]">
          {Math.round(transform.k * 100)}%
        </span>
      </div>

      {/* Forensic Epistemic Legend & Stats Footer */}
      <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 rounded-[6px] border border-[#242E40] bg-[#101620]/94 px-3 py-1.5 text-[11px] text-[#98A6BC]">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 bg-[#6C9BF2]" />
            <span>Evidence-backed</span>
          </span>
          <span className="text-[#4B586E]">·</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 border-t border-dashed border-[#8D9AB0]" />
            <span>Unverified / Possible</span>
          </span>
          <span className="hidden md:inline text-[#4B586E]">·</span>
          <span className="hidden md:inline text-[#8593A8]">
            Layout proximity does not establish real-world association.
          </span>
        </div>
        <span className="rounded-[6px] border border-[#242E40] bg-[#101620]/94 px-2.5 py-1.5 font-mono text-[10.5px] text-[#9BA9BE] tabular-nums">
          {visibleNodeList.length}/{nodes.length} nodes · {visibleEdges.length}/{edges.length} edges
          {' · '}Shift+Click multi-select
        </span>
      </div>
    </div>
  );
}
