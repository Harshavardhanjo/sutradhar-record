import { z } from "zod";
import { limit } from "@/lib/ratelimit";
import { judgeLive } from "@/lib/llm/services";
import { budgetGate, callCtx, clip, handleError, LIMITS, readJson, str, tail } from "../_util";

export const maxDuration = 15;

// Cost review F2: a real call is ≈ 3–5 KB (estimated); this used to accept 300k characters per call.
const JudgeIn = z.object({
  items: z
    .array(z.object({ id: str(80), kind: str(40), textRequired: clip(LIMITS.itemTextChars), matchMode: str(20), own: z.boolean().optional(), topic: clip(160).optional() }))
    .max(LIMITS.maxItems),
  beats: z.array(z.object({ id: str(80), title: clip(160), cue: clip(400), text: clip(400).optional() })).max(LIMITS.maxBeats),
  newText: tail(1200), // speech since the last check; normally a sentence or two
  context: tail(3000), // last ~45 s
  transcript: str(LIMITS.transcriptChars), // only used to verify quotes server-side, never sent to the model
});

// Server deadline just under the browser's ~4 s abort (PR C), and no SDK retries (cost review F11).
const JUDGE_SERVER_TIMEOUT_MS = 3500;

export async function POST(req: Request) {
  const limited = limit(req, "judge");
  if (limited) return limited;
  const busy = budgetGate();
  if (busy) return busy;
  try {
    const body = await readJson(req, 64_000, JudgeIn);
    const ctx = callCtx(req, "judge", { timeoutMs: JUDGE_SERVER_TIMEOUT_MS, maxRetries: 0 });
    const r = await judgeLive(body, {}, ctx);
    console.log(`[judge] ms=${r.ms} provider=${r.provider} items=${body.items.length} words=${body.newText.split(/\s+/).length} covered=${r.covered.length}`);
    return Response.json({ ...r, usage: ctx.tally }); // N6: token counts only, for /ops
  } catch (e) {
    return handleError(e);
  }
}
