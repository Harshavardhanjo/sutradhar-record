import { judgeLive } from "@/lib/llm/services";
import type { JudgeRequest } from "@/lib/match/engine";
import { handleError, readJson } from "../_util";

export const maxDuration = 15;

export async function POST(req: Request) {
  try {
    const body = await readJson<JudgeRequest>(req, 300_000);
    return Response.json(await judgeLive(body));
  } catch (e) {
    return handleError(e);
  }
}
