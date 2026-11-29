// Timing of the "off script" nudge (N5). Run: npx tsx lib/offscript.test.ts (also run by `npm run selftest`).
import assert from "node:assert/strict";
import { OFF_SCRIPT_MS, PART_OFF_SCRIPT_MS, isOffScript, newlySaid, partOffScript } from "./offscript";

assert.equal(PART_OFF_SCRIPT_MS, 15_000);
assert.equal(OFF_SCRIPT_MS, 20_000, "whole-video mode keeps its 20 s");

// Simulate a part take on the record page's 500 ms clock. Meera covers a point at 4 s, then talks about
// something else. Returns the first clock time the strip turns amber, or null.
function firstNudge(ticksAtMs: number[], endMs: number, pointsTotal: number) {
  let last = 0;
  let left = pointsTotal;
  for (let now = 0; now <= endMs; now += 500) {
    for (const t of ticksAtMs) if (t > now - 500 && t <= now) (last = t), left--;
    if (partOffScript(now, last, left)) return now;
  }
  return null;
}
assert.equal(firstNudge([4_000], 60_000, 3), 19_500, "nudge ~15 s after the last ✓ (4 s + 15 s, next 500 ms tick)");
assert.equal(firstNudge([], 60_000, 3), 15_500, "no ✓ at all: nudge ~15 s into the take");
assert.equal(firstNudge([], 15_000, 3), null, "never in the first 15 s");
assert.equal(firstNudge([10_000, 22_000], 36_000, 3), null, "each ✓ restarts the 15 s");
assert.equal(firstNudge([10_000, 22_000], 60_000, 3), 37_500, "…and nudges 15 s after the last one");
assert.equal(firstNudge([2_000, 3_000], 60_000, 2), null, "part covered: no nudge, however long the creator talks");

// a ✓ clears it at once
assert.equal(partOffScript(30_000, 10_000, 1), true);
assert.equal(partOffScript(30_000, 30_000, 1), false);
// whole-video mode, same rule with its own threshold
assert.equal(isOffScript(25_000, 20_001, OFF_SCRIPT_MS), true);
assert.equal(isOffScript(19_000, 19_000, OFF_SCRIPT_MS), false);

assert.deepEqual(newlySaid(new Set(["a"]), ["a", "b"]), ["b"]);
assert.deepEqual(newlySaid(new Set(["a", "b"]), ["a"]), []);

console.log("ok   offscript: part-mode nudge timing");
