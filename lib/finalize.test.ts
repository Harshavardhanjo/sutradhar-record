// Unit test for the full-take check's 'end of words → ✓' delay (N6, G-1). Run: npx tsx --test lib/finalize.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { finalTicks } from "./finalize";
import type { Coverage } from "./types";

test("final-pass tick delay counts the stop wait and puts endMs on the recStart clock", () => {
  // recStart at 1000; STT t=0 is 300 ms later; Stop pressed at 61000 (60 s take); the words ended at 55 s
  // on the STT clock (55.3 s on the recStart clock); the answer landed at 64000 (3 s after Stop).
  const cov: Coverage = {
    a: { itemId: "a", status: "said", source: "final_pass", endMs: 55_000 },
    b: { itemId: "b", status: "said", source: "final_pass", endMs: 50_000 }, // ticked before: not counted
    c: { itemId: "c", status: "said", source: "live_judge", endMs: 40_000 }, // not the final pass
  };
  const ticks = finalTicks(cov, new Set(["b"]), { stopAt: 61_000, durationMs: 60_000, offsetMs: 300 }, 64_000);
  // 3000 ms after Stop + (60000 − 300 − 55000) ms before Stop = 7700
  assert.deepEqual(ticks, [{ itemId: "a", ms: 7_700, via: "final_pass" }]);
});

test("no clock → no final-pass ticks", () => {
  const cov: Coverage = { a: { itemId: "a", status: "said", source: "final_pass", endMs: 1 } };
  assert.deepEqual(finalTicks(cov, new Set(), undefined, 5_000), []);
});
