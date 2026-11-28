import { limit } from "@/lib/ratelimit";
import { extractBrief } from "@/lib/llm/services";
import { handleError, jsonError, readJson } from "../_util";

export const maxDuration = 60;

export async function POST(req: Request) {
  const limited = limit(req, "llm");
  if (limited) return limited;
  try {
    const { brief } = await readJson<{ brief: string }>(req);
    if (!brief || brief.trim().length < 20) return jsonError("Brief is too short. Paste the full brief.");
    if (brief.length > 30_000) return jsonError("Brief is too long (max ~30k characters).");
    const result = await extractBrief(brief);
    return Response.json(result);
  } catch (e) {
    return handleError(e);
  }
}
