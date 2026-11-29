// Per-IP fixed-window rate limits (HACKATHON §6). In-memory per serverless instance:
// best effort, not a hard guarantee — provider-side spend caps are the backstop.

type Bucket = { count: number; resetAt: number };
const buckets = new Map<string, Bucket>();

export const LIMITS = {
  // Per-IP limits are generous on purpose: judges at a venue share one IP. The global daily budget
  // (lib/budget.ts) is the real spend cap (M4 decision, 29 Nov).
  llm: { max: 60, windowMs: 60_000 }, // brief, brief-parse, plan, script, prep
  // Final pass (Sonnet, once per stopped take or pickup). Own bucket so setup calls can't starve it, and so
  // it can't be looped at the shared limit (cost review F1). 30/min so several takes stopped behind one venue
  // NAT aren't refused (review F4); the daily budget is the spend cap.
  final: { max: 30, windowMs: 60_000 },
  judge: { max: 120, windowMs: 60_000 }, // live judge: per sentence + on in-progress speech (~40–60/min per recording)
  stt: { max: 120, windowMs: 60 * 60_000 }, // recording / voice-input sessions per hour
  share: { max: 10, windowMs: 60 * 60_000 },
  sync: { max: 120, windowMs: 60 * 60_000 },
} as const;

export function clientIp(req: Request): string {
  const h = req.headers;
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "local").trim();
}

/** Returns null if allowed, or a 429 Response with a friendly message. */
export function limit(req: Request, kind: keyof typeof LIMITS): Response | null {
  const { max, windowMs } = LIMITS[kind];
  const key = `${kind}:${clientIp(req)}`;
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    b = { count: 0, resetAt: now + windowMs };
    buckets.set(key, b);
  }
  b.count++;
  if (buckets.size > 5000) for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k);
  if (b.count <= max) return null;
  const retry = Math.ceil((b.resetAt - now) / 1000);
  return Response.json(
    { error: `Demo is busy — try again in ${retry > 90 ? `${Math.ceil(retry / 60)} minutes` : "a minute"}.`, busy: true },
    { status: 429, headers: { "Retry-After": String(retry) } },
  );
}
