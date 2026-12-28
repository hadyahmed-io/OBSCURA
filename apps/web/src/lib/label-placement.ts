export interface LabelRequest {
  id: string;
  text: string;
  size: number;
  /** Places to try, best first. The angle is in degrees. */
  spots: Array<{ x: number; y: number; angle: number }>;
  /** Placed even where it covers something. */
  force?: boolean;
}

export interface Disc {
  x: number;
  y: number;
  r: number;
}

export interface PlacedLabel {
  x: number;
  y: number;
  angle: number;
}

/**
 * Finds room for labels in the order given. A label with no free spot is left out, because two
 * labels on top of each other tell the reader less than one.
 */
export function placeLabels(
  requests: readonly LabelRequest[],
  obstacles: readonly Disc[],
): Map<string, PlacedLabel> {
  const cell = 80;
  const grid = new Map<string, Disc[]>();
  const cellsOf = (d: Disc) => {
    const keys: string[] = [];
    for (let cx = Math.floor((d.x - d.r) / cell); cx <= Math.floor((d.x + d.r) / cell); cx++) {
      for (let cy = Math.floor((d.y - d.r) / cell); cy <= Math.floor((d.y + d.r) / cell); cy++) {
        keys.push(`${cx}:${cy}`);
      }
    }
    return keys;
  };
  const add = (d: Disc) => {
    for (const key of cellsOf(d)) {
      const bucket = grid.get(key);
      if (bucket) bucket.push(d);
      else grid.set(key, [d]);
    }
  };
  const isFree = (d: Disc) =>
    cellsOf(d).every((key) =>
      (grid.get(key) ?? []).every((o) => Math.hypot(o.x - d.x, o.y - d.y) >= o.r + d.r),
    );
  obstacles.forEach(add);

  const placed = new Map<string, PlacedLabel>();
  for (const { id, text, size, spots, force } of requests) {
    // A line of text is treated as a row of discs, which works at any angle.
    const half = (text.length * size * 0.54) / 2;
    const r = size * 0.55;
    const discsAt = (spot: PlacedLabel): Disc[] => {
      const cos = Math.cos((spot.angle * Math.PI) / 180);
      const sin = Math.sin((spot.angle * Math.PI) / 180);
      const steps = Math.max(1, Math.ceil((half * 2) / size));
      return Array.from({ length: steps + 1 }, (_, i) => {
        const along = -half + (i / steps) * half * 2;
        return { x: spot.x + cos * along, y: spot.y + sin * along, r };
      });
    };
    const spot = spots.find((s) => discsAt(s).every(isFree)) ?? (force ? spots[0] : undefined);
    if (!spot) continue;
    placed.set(id, spot);
    discsAt(spot).forEach(add);
  }
  return placed;
}
