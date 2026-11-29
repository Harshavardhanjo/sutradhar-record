import { z } from "zod";
import { limit } from "@/lib/ratelimit";
import { scriptPointers } from "@/lib/llm/services";
import { budgetGate, callCtx, clip, handleError, jsonError, readJson, str } from "../_util";

export const maxDuration = 45;

const ScriptIn = z.object({
  segments: z.array(z.object({ id: str(40), title: clip(300), text: str(20_000) })).max(40),
});

// Find 1–4 pointers per segment of the creator's own script (verbatim-checked).
export async function POST(req: Request) {
  const limited = limit(req, "llm");
  if (limited) return limited;
  const busy = budgetGate();
  if (busy) return busy;
  try {
    const { segments } = await readJson(req, 40_000, ScriptIn);
    if (!segments.length) return jsonError("No segments.");
    if (segments.reduce((n, s) => n + s.text.length, 0) > 20_000) return jsonError("Script is too long (max ~20k characters).");
    return Response.json({ items: await scriptPointers(segments.slice(0, 12), callCtx(req, "script")) });
  } catch (e) {
    return handleError(e);
  }
}
