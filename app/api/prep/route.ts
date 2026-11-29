import { z } from "zod";
import { limit } from "@/lib/ratelimit";
import { shootPrep } from "@/lib/llm/services";
import { budgetGate, callCtx, clip, handleError, jsonError, LIMITS, readJson, str } from "../_util";

export const maxDuration = 45;

const PrepIn = z.object({
  parts: z
    .array(
      z.object({
        id: str(40),
        title: clip(300),
        text: str(20_000).optional(),
        points: z.array(z.object({ id: str(80), text: clip(LIMITS.itemTextChars) })).max(30),
      }),
    )
    .max(40),
});

// Shoot prep: glanceable cues per point, an opening line and a target time per part (the creator can edit all of it).
export async function POST(req: Request) {
  const limited = limit(req, "llm");
  if (limited) return limited;
  const busy = budgetGate();
  if (busy) return busy;
  try {
    const { parts } = await readJson(req, 40_000, PrepIn);
    if (!parts.length) return jsonError("No parts.");
    if (JSON.stringify(parts).length > 20_000) return jsonError("Script is too long (max ~20k characters).");
    const t0 = Date.now();
    const out = await shootPrep(parts.slice(0, 12), callCtx(req, "prep"));
    console.log(`[prep] ms=${Date.now() - t0} parts=${out.length}`);
    return Response.json({ parts: out });
  } catch (e) {
    return handleError(e);
  }
}
