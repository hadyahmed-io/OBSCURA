import type { InvestigationGraph } from './graph.js';
import type { ForceLayoutOptions, LayoutPosition } from './types.js';

function hashStringSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministic Fruchterman-Reingold force-directed layout respecting pinned nodes.
 *
 * Complexity:
 * - Time:  O(iterations * (V^2 + E)) for exact pairwise repulsion; iterations scale down
 *          smoothly on larger graphs to remain responsive inside a Web Worker.
 * - Space: O(V) for coordinate and displacement arrays.
 */
export function computeForceLayout(
  graph: InvestigationGraph,
  options: ForceLayoutOptions = {},
): Record<string, LayoutPosition> {
  const nodes = graph.getNodes();
  const n = nodes.length;
  if (n === 0) return {};

  const width = options.width ?? 1000;
  const height = options.height ?? 680;
  const cx = width / 2;
  const cy = height / 2;

  const defaultIterations = n > 250 ? 60 : n > 100 ? 110 : 160;
  const iterations = options.iterations ?? defaultIterations;
  const area = width * height;
  const k = options.springLength ?? Math.max(95, Math.min(190, Math.sqrt(area / Math.max(1, n)) * 0.65));
  const repulsionScale = options.repulsion ?? 0.95;
  const gravity = options.gravity ?? 0.08;

  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const dx = new Float64Array(n);
  const dy = new Float64Array(n);
  const pinned = new Uint8Array(n);
  const indexById = new Map<string, number>();

  const radius = Math.min(width, height) * 0.34;
  for (let i = 0; i < n; i += 1) {
    const node = nodes[i]!;
    indexById.set(node.id, i);
    const isPinned = Boolean(node.pinned);
    pinned[i] = isPinned ? 1 : 0;

    if (typeof node.graphX === 'number' && typeof node.graphY === 'number') {
      x[i] = node.graphX;
      y[i] = node.graphY;
    } else {
      // Deterministic golden-angle spiral initialization
      const angle = i * 2.399963229728653 + (hashStringSeed(node.id) % 360) * 0.001;
      const r = radius * Math.sqrt((i + 0.5) / n);
      x[i] = cx + Math.cos(angle) * r;
      y[i] = cy + Math.sin(angle) * r;
    }
  }

  const edges = graph.getEdges();
  let temperature = Math.min(width, height) * 0.14;
  const cooling = temperature / (iterations + 1);

  for (let iter = 0; iter < iterations; iter += 1) {
    dx.fill(0);
    dy.fill(0);

    // Pairwise repulsive forces
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        const vx = x[i]! - x[j]!;
        const vy = y[i]! - y[j]!;
        const distSq = vx * vx + vy * vy + 0.01;
        const dist = Math.sqrt(distSq);
        const force = ((k * k) / dist) * repulsionScale;
        const fx = (vx / dist) * force;
        const fy = (vy / dist) * force;
        dx[i] = dx[i]! + fx;
        dy[i] = dy[i]! + fy;
        dx[j] = dx[j]! - fx;
        dy[j] = dy[j]! - fy;
      }
    }

    // Edge spring attraction
    for (const edge of edges) {
      const i = indexById.get(edge.sourceEntityId);
      const j = indexById.get(edge.targetEntityId);
      if (i === undefined || j === undefined || i === j) continue;

      const vx = x[i]! - x[j]!;
      const vy = y[i]! - y[j]!;
      const dist = Math.sqrt(vx * vx + vy * vy + 0.01);
      const force = (dist * dist) / k;
      const fx = (vx / dist) * force;
      const fy = (vy / dist) * force;
      dx[i] = dx[i]! - fx;
      dy[i] = dy[i]! - fy;
      dx[j] = dx[j]! + fx;
      dy[j] = dy[j]! + fy;
    }

    // Mild gravity toward center so isolated components stay visible
    for (let i = 0; i < n; i += 1) {
      if (pinned[i]) continue;
      dx[i] = dx[i]! + (cx - x[i]!) * gravity;
      dy[i] = dy[i]! + (cy - y[i]!) * gravity;

      const disp = Math.sqrt(dx[i]! * dx[i]! + dy[i]! * dy[i]!) || 1;
      const step = Math.min(disp, temperature);
      x[i] = x[i]! + (dx[i]! / disp) * step;
      y[i] = y[i]! + (dy[i]! / disp) * step;
    }

    temperature = Math.max(1, temperature - cooling);
  }

  const positions: Record<string, LayoutPosition> = {};
  for (let i = 0; i < n; i += 1) {
    const node = nodes[i]!;
    positions[node.id] = {
      x: Math.round(x[i]! * 10) / 10,
      y: Math.round(y[i]! * 10) / 10,
      pinned: Boolean(pinned[i]),
    };
  }
  return positions;
}
