// Tokens and estimated $ for the paid calls behind one take (N6). Safe to import in the browser.
//
// The judge and final routes return a tally as `usage`. The record page sums them into `take.timing`,
// which syncs inside the take's existing `coverage` JSON (no migration), and /ops reads them back.
// Numbers only: no prompt or transcript text ever goes in here.

export type UsageTally = { calls: number; in: number; out: number; cacheRead: number; cacheWrite: number; usd: number };

export const emptyTally = (): UsageTally => ({ calls: 0, in: 0, out: 0, cacheRead: 0, cacheWrite: 0, usd: 0 });

const KEYS = ["calls", "in", "out", "cacheRead", "cacheWrite", "usd"] as const;

/** a + b, ignoring anything that isn't a finite, non-negative number (the client sends this back to us). */
export function addTally(a: Partial<UsageTally> | undefined | null, b: Partial<UsageTally> | undefined | null): UsageTally {
  const t = emptyTally();
  for (const src of [a, b]) {
    if (!src || typeof src !== "object") continue;
    for (const k of KEYS) {
      const v = Number(src[k]);
      if (Number.isFinite(v) && v >= 0) t[k] += v;
    }
  }
  t.usd = Math.round(t.usd * 1e6) / 1e6;
  return t;
}
