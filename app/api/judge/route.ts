import { limit } from "@/lib/ratelimit";
import { judgeLive } from "@/lib/llm/services";
import type { JudgeRequest } from "@/lib/match/engine";
import { handleError, readJson } from "../_util";

export const maxDuration = 15;

export async function POST(req: Request) {
  const limited = limit(req, "judge");
  if (limited) return limited;
  try {
    const body = await readJson<JudgeRequest>(req, 300_000);
    const r = await judgeLive(body);
    console.log(`[judge] ms=${r.ms} provider=${r.provider} items=${body.items.length} words=${body.newText.split(/\s+/).length} covered=${r.covered.length}`);
    return Response.json(r);
  } catch (e) {
    return handleError(e);
  }
}
