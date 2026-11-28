import { limit } from "@/lib/ratelimit";
import { shootPrep, type PrepPart } from "@/lib/llm/services";
import { handleError, jsonError, readJson } from "../_util";

export const maxDuration = 45;

// Shoot prep: glanceable cues per point, an opening line and a target time per part (the creator can edit all of it).
export async function POST(req: Request) {
  const limited = limit(req, "llm");
  if (limited) return limited;
  try {
    const { parts } = await readJson<{ parts: PrepPart[] }>(req);
    if (!parts?.length) return jsonError("No parts.");
    if (JSON.stringify(parts).length > 20_000) return jsonError("Script is too long (max ~20k characters).");
    const t0 = Date.now();
    const out = await shootPrep(parts.slice(0, 12));
    console.log(`[prep] ms=${Date.now() - t0} parts=${out.length}`);
    return Response.json({ parts: out });
  } catch (e) {
    return handleError(e);
  }
}
