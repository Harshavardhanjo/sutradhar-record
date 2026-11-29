import { z } from "zod";
import { limit } from "@/lib/ratelimit";
import { finalPass } from "@/lib/llm/services";
import type { MustSayItem } from "@/lib/types";
import { budgetGate, callCtx, handleError, ItemIn, LIMITS, readJson, str } from "../_util";

export const maxDuration = 30;

// Cost review F1: this used to accept 400k characters (≈ $0.29 a call on Sonnet, estimated).
const FinalIn = z.object({
  items: z.array(ItemIn).max(LIMITS.maxItems),
  live: z.record(str(80), str(20)).refine((r) => Object.keys(r).length <= LIMITS.maxItems, "has too many entries"),
  transcript: str(LIMITS.transcriptChars),
});

// The browser drops the final pass after 10 s (lib/finalize.ts runFinalPass). req.signal cancels the call when
// it does; this deadline sits just under it as the backstop, and a retry would always land after the browser
// has moved on (F11).
const FINAL_SERVER_TIMEOUT_MS = 9500;

export async function POST(req: Request) {
  const limited = limit(req, "final");
  if (limited) return limited;
  const busy = budgetGate();
  if (busy) return busy;
  try {
    const body = await readJson(req, 96_000, FinalIn);
    const ctx = callCtx(req, "final", { timeoutMs: FINAL_SERVER_TIMEOUT_MS, maxRetries: 0 });
    const r = await finalPass({ items: body.items as unknown as MustSayItem[], live: body.live, transcript: body.transcript }, ctx);
    console.log(`[final] ms=${r.ms} items=${body.items.length} chars=${body.transcript.length} results=${r.results.length}`);
    return Response.json({ ...r, usage: ctx.tally }); // N6: token counts only, for /ops
  } catch (e) {
    return handleError(e);
  }
}
