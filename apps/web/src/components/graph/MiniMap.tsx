import { useEffect, useState } from 'react';
import type { LayoutPosition } from '@obscura/core';
import type { InvestigationGraphPayload } from '@obscura/shared';
import { api } from '../../api/client.js';
import { runGraphAnalysisInWorker } from '../../lib/graph-worker.js';

interface Drawing {
  graph: InvestigationGraphPayload;
  at: Record<string, LayoutPosition>;
}

/** The case's own connections, drawn small. Names are shown for the best connected only. */
export function MiniMap({ caseId, className }: { caseId: string; className?: string }) {
  const [drawing, setDrawing] = useState<Drawing | null>(null);

  useEffect(() => {
    let active = true;
    let cancel: (() => void) | undefined;
    setDrawing(null);
    api.graph
      .get(caseId)
      .then(async (graph) => {
        const saved = graph.nodes.every((n) => n.graphX !== null && n.graphY !== null);
        if (saved) {
          return {
            graph,
            at: Object.fromEntries(
              graph.nodes.map((n) => [n.id, { x: n.graphX!, y: n.graphY!, pinned: n.pinned }]),
            ),
          };
        }
        const job = runGraphAnalysisInWorker(
          {
            nodes: graph.nodes,
            edges: graph.edges,
            computeLayout: true,
            layoutOptions: { width: 1000, height: 560 },
          },
          () => undefined,
        );
        cancel = job.cancel;
        return { graph, at: (await job.promise).layout ?? {} };
      })
      .then((next) => {
        if (active) setDrawing(next);
      })
      // The drawing is an extra. Without it the case is still named and one click away.
      .catch(() => undefined);
    return () => {
      active = false;
      cancel?.();
    };
  }, [caseId]);

  const placed = drawing?.graph.nodes.filter((n) => drawing.at[n.id]) ?? [];
  if (!drawing || placed.length < 2) return null;

  const xs = placed.map((n) => drawing.at[n.id]!.x);
  const ys = placed.map((n) => drawing.at[n.id]!.y);
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
  const width = 620;
  const height = 300;
  const pad = { x: 80, y: 30 };
  const px = (x: number) => pad.x + ((x - left) / (right - left || 1)) * (width - pad.x * 2);
  const py = (y: number) => pad.y + ((y - top) / (bottom - top || 1)) * (height - pad.y * 2 - 8);
  const named = new Set(
    [...placed]
      .sort((a, b) => b.degree - a.degree)
      .slice(0, 5)
      .map((n) => n.id),
  );

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`Map of ${placed.length} people and things and ${drawing.graph.edges.length} connections`}
      className={className}
    >
      <g stroke="var(--c-edge)" strokeWidth="1.25">
        {drawing.graph.edges.map((e) => {
          const a = drawing.at[e.sourceEntityId];
          const b = drawing.at[e.targetEntityId];
          if (!a || !b) return null;
          return (
            <line
              key={e.id}
              x1={px(a.x)}
              y1={py(a.y)}
              x2={px(b.x)}
              y2={py(b.y)}
              strokeDasharray={e.supportingEvidenceIds.length === 0 ? '4 4' : undefined}
            />
          );
        })}
      </g>
      {placed.map((n) => {
        const { x, y } = drawing.at[n.id]!;
        const r = Math.min(9, 4 + n.degree * 0.7);
        return (
          <g key={n.id} transform={`translate(${px(x)} ${py(y)})`}>
            <circle r={r} fill="var(--c-ground)" stroke="var(--c-ink)" strokeWidth="1.75" />
            {named.has(n.id) && (
              <text
                y={r + 15}
                textAnchor="middle"
                fontSize="13"
                fill="var(--c-ink)"
                stroke="var(--c-ground)"
                strokeWidth="4"
                paintOrder="stroke"
              >
                {n.name.length > 22 ? `${n.name.slice(0, 21)}…` : n.name}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
