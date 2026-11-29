import { z } from "zod";
import { limit } from "@/lib/ratelimit";
import { extractBrief } from "@/lib/llm/services";
import { MATCH_LANGS } from "@/lib/match/lang";
import { budgetGate, callCtx, handleError, jsonError, readJson } from "../_util";

export const maxDuration = 60;

const BriefIn = z.object({ brief: z.string(), language: z.enum(MATCH_LANGS).optional() });

export async function POST(req: Request) {
  const limited = limit(req, "llm");
  if (limited) return limited;
  const busy = budgetGate();
  if (busy) return busy;
  try {
    const { brief, language } = await readJson(req, 40_000, BriefIn);
    if (brief.trim().length < 20) return jsonError("Brief is too short. Paste the full brief.");
    if (brief.length > 30_000) return jsonError("Brief is too long (max ~30k characters).");
    const result = await extractBrief(brief, callCtx(req, "brief"), language);
    return Response.json(result);
  } catch (e) {
    return handleError(e);
  }
}
