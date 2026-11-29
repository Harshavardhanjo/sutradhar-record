import { z } from "zod";
import { limit } from "@/lib/ratelimit";
import { planBeats } from "@/lib/llm/services";
import type { MustSayItem } from "@/lib/types";
import { budgetGate, callCtx, clip, handleError, ItemIn, jsonError, LIMITS, readJson, str } from "../_util";

export const maxDuration = 45;

// Issues L7 / cost review F1: free-text fields are capped so this can't be used as a general Sonnet proxy.
const PlanIn = z.object({
  idea: str(3000), // a 2-min spoken idea is ≈ 2k characters (estimated)
  items: z.array(ItemIn).max(LIMITS.maxItems),
  placement: str(500).optional(),
  previous: z
    .object({
      beats: z.array(z.looseObject({ title: clip(160), cue: clip(400) })).max(LIMITS.maxBeats),
      integrationDraft: str(4000).optional(),
    })
    .optional(),
  instruction: str(2000).optional(),
});

export async function POST(req: Request) {
  const limited = limit(req, "llm");
  if (limited) return limited;
  const busy = budgetGate();
  if (busy) return busy;
  try {
    const body = await readJson(req, 96_000, PlanIn);
    if (!body.idea.trim()) return jsonError("Tell us your video idea first.");
    return Response.json(await planBeats({ ...body, items: body.items as unknown as MustSayItem[] }, callCtx(req, "plan")));
  } catch (e) {
    return handleError(e);
  }
}
