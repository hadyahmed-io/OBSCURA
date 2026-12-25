# OBSCURA — Timeline Reconstruction Engine (Phase 4)

## 1. Design Philosophy: Explicit Uncertainty & Timezone Discipline

Real-world investigative records rarely share uniform UTC timestamps with second-level precision. `@obscura/core/timeline-engine` models every event as an explicit **uncertainty interval** rather than forcing ambiguous statements into fake exact UTC instants:

- **Timezone Semantics (`timezone.ts`)**: Local wall-clock times paired with a declared IANA timezone (`America/New_York`, `Europe/Berlin`, `Asia/Tokyo`, `UTC`, etc.) are converted to canonical UTC epoch milliseconds via two-pass fixed-point `Intl.DateTimeFormat` offset resolution (handling DST transitions without external date libraries).
- **No Silent UTC Assumption**: When a source provides a local clock time without proving its timezone, investigators explicitly select `UNSPECIFIED`. OBSCURA widens that event's uncertainty window by `[-14h, +12h]` (covering global UTC-12..UTC+14 offsets), marks its ordering as `estimated`, and surfaces a `timezone_ambiguity` warning.
- **Unanchored Records**: Events with `unknown` precision and unparseable raw date descriptions (e.g., *"Prior to winter shipment"*) are isolated in a dedicated **Unanchored** section rather than given fabricated dates.

## 2. Core Algorithms & Complexity

| Algorithm | Implementation | Time Complexity | Space Complexity | Notes |
| --- | --- | --- | --- | --- |
| **Temporal Bound Resolution (`resolveTemporalBounds`)** | Precision-aware interval expansion (`exact`, `minute`, `hour`, `day`, `month`, `year`, `approximate`, `unknown`) + `UNSPECIFIED` TZ widening | `O(1)` per event | `O(1)` | Detects `endTimestamp < startTimestamp` as `invalidRange` |
| **Chronological Ordering & Certainty** | Sort by `(anchorStartMs, earliestStartMs, title)` + pairwise neighbor interval overlap check | `O(N log N)` | `O(N)` | Labels each event `established` (`prev.latestEnd < cur.earliestStart`) vs `estimated` |
| **Concurrent Swimlane Partitioning** | Greedy interval partitioning tracking active lane end-times | `O(N log N)` | `O(L)` (`L ≤ N`) | Guarantees zero visual overlap between concurrent duration bars |
| **Sweep-Line Overlap & Impossible Location Conflict** | Active-set interval sweep over sorted anchored events | `O(N log N + K)` (`K` overlaps) | `O(N)` | Flags `impossible_location_overlap` whenever a shared entity appears in overlapping events at distinct non-empty locations |
| **Constraint & Gap Detection** | Consecutive delta scan + adaptive threshold (`max(24h, 2.5 × medianΔ)`) + explicit `OCCURRED_BEFORE` validation | `O(N + C)` (`C` constraints) | `O(N)` | Highlights missing timeline periods and temporal proximity pairs |

## 3. Known Limitations

- **Travel-Time Physics**: `impossible_location_overlap` currently flags simultaneous distinct locations (`overlap`). Computing minimum travel time between non-overlapping geolocations (e.g., London → Zurich in 15 minutes) requires geocoded coordinates, which can be layered on later.
- **Calendar Fuzziness**: Free-text phrases without numeric anchors (e.g., *"early autumn"*) remain cleanly unanchored until an investigator provides a bounded date or year precision.
