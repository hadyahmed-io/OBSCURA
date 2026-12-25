/**
 * Bounded Optimal String Alignment (Damerau-Levenshtein) edit distance.
 * Supports insertion, deletion, substitution, and adjacent character transposition
 * (cost 1 each), with an early-exit bound `maxDistance` so non-matching vocabulary
 * candidates are rejected rapidly.
 *
 * Returns a value in `[0, maxDistance]` if within budget, or `maxDistance + 1` if exceeded.
 *
 * Complexity:
 * - Time: O(|a| * |b|) worst case, typically pruned early when row minima exceed `maxDistance`.
 * - Space: O(min(|a|, |b|)) rolling rows.
 */
export function damerauLevenshteinBounded(a: string, b: string, maxDistance: number): number {
  if (a === b) return 0;
  if (maxDistance <= 0) return maxDistance + 1;

  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDistance) {
    return maxDistance + 1;
  }
  if (lenA === 0) return lenB <= maxDistance ? lenB : maxDistance + 1;
  if (lenB === 0) return lenA <= maxDistance ? lenA : maxDistance + 1;

  let prevPrev = new Int32Array(lenB + 1);
  let prev = new Int32Array(lenB + 1);
  let curr = new Int32Array(lenB + 1);

  for (let j = 0; j <= lenB; j += 1) {
    prev[j] = j;
  }

  for (let i = 1; i <= lenA; i += 1) {
    curr[0] = i;
    let rowMin = i;
    const chA = a.charCodeAt(i - 1);

    for (let j = 1; j <= lenB; j += 1) {
      const chB = b.charCodeAt(j - 1);
      const cost = chA === chB ? 0 : 1;

      const del = (prev[j] ?? maxDistance + 1) + 1;
      const ins = (curr[j - 1] ?? maxDistance + 1) + 1;
      const sub = (prev[j - 1] ?? maxDistance + 1) + cost;
      let val = del < ins ? del : ins;
      if (sub < val) val = sub;

      if (
        i > 1 &&
        j > 1 &&
        chA === b.charCodeAt(j - 2) &&
        a.charCodeAt(i - 2) === chB
      ) {
        const trans = (prevPrev[j - 2] ?? maxDistance + 1) + 1;
        if (trans < val) val = trans;
      }

      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }

    if (rowMin > maxDistance) {
      return maxDistance + 1;
    }

    const tmp = prevPrev;
    prevPrev = prev;
    prev = curr;
    curr = tmp;
  }

  const finalDist = prev[lenB] ?? maxDistance + 1;
  return finalDist <= maxDistance ? finalDist : maxDistance + 1;
}

/**
 * Deterministic Jaro-Winkler string similarity in `[0, 1]`.
 * Used for fuzzy identity matching and duplicate/conflicting-entity detection.
 */
export function jaroWinklerSimilarity(rawA: string, rawB: string): number {
  const a = rawA.trim().toLowerCase();
  const b = rawB.trim().toLowerCase();
  if (a === b) return a.length === 0 ? 0 : 1;
  if (a.length === 0 || b.length === 0) return 0;

  const matchWindow = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const matchedA = new Uint8Array(a.length);
  const matchedB = new Uint8Array(b.length);

  let matches = 0;
  for (let i = 0; i < a.length; i += 1) {
    const start = Math.max(0, i - matchWindow);
    const end = Math.min(b.length - 1, i + matchWindow);
    for (let j = start; j <= end; j += 1) {
      if (matchedB[j] === 1 || a[i] !== b[j]) continue;
      matchedA[i] = 1;
      matchedB[j] = 1;
      matches += 1;
      break;
    }
  }

  if (matches === 0) return 0;

  let transpositions = 0;
  let k = 0;
  for (let i = 0; i < a.length; i += 1) {
    if (matchedA[i] === 0) continue;
    while (k < b.length && matchedB[k] === 0) k += 1;
    if (a[i] !== b[k]) transpositions += 1;
    k += 1;
  }

  const m = matches;
  const jaro = (m / a.length + m / b.length + (m - transpositions / 2) / m) / 3;

  let prefix = 0;
  const maxPrefix = Math.min(4, a.length, b.length);
  while (prefix < maxPrefix && a[prefix] === b[prefix]) {
    prefix += 1;
  }

  return jaro + prefix * 0.1 * (1 - jaro);
}

/**
 * Jaccard similarity over two token lists `[0, 1]`.
 */
export function jaccardTokenSimilarity(
  tokensA: readonly string[],
  tokensB: readonly string[],
): number {
  if (tokensA.length === 0 && tokensB.length === 0) return 0;
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  let intersection = 0;
  for (const tok of setA) {
    if (setB.has(tok)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}
