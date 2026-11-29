// "Off script" nudge timing, shared by whole-video mode and part mode (N5).
// Whole-video mode: the segment tracker says when speech matches the script. Part mode has no tracker, so
// progress there is a point of the current part being covered. Either way the nudge shows once the creator has
// gone `thresholdMs` without progress, and never in the first `thresholdMs` of the take.

/** Whole-video mode: improvising this long → "back to <segment>". */
export const OFF_SCRIPT_MS = 20_000;
/** Part mode: this long with no point of the part covered → "Back to: <next point>". Parts are short. */
export const PART_OFF_SCRIPT_MS = 15_000;

/** takeMs: time since the take started. sinceProgressMs: time since the last on-script moment. */
export function isOffScript(takeMs: number, sinceProgressMs: number, thresholdMs: number): boolean {
  return sinceProgressMs > thresholdMs && takeMs > thresholdMs;
}

/** Part mode: off script only while the part still has points left to say. */
export function partOffScript(takeMs: number, lastProgressTakeMs: number, pointsLeft: number, thresholdMs = PART_OFF_SCRIPT_MS): boolean {
  return pointsLeft > 0 && isOffScript(takeMs, takeMs - lastProgressTakeMs, thresholdMs);
}

/** Ids in `now` that are newly said compared with `before` (a ✓ appeared). */
export function newlySaid(before: Set<string>, now: Iterable<string>): string[] {
  return [...now].filter((id) => !before.has(id));
}
