import { limit } from "@/lib/ratelimit";
import { scriptPointers } from "@/lib/llm/services";
import { handleError, jsonError, readJson } from "../_util";

export const maxDuration = 45;

// Find 1–4 pointers per segment of the creator's own script (verbatim-checked).
export async function POST(req: Request) {
  const limited = limit(req, "llm");
  if (limited) return limited;
  try {
    const { segments } = await readJson<{ segments: { id: string; title: string; text: string }[] }>(req);
    if (!segments?.length) return jsonError("No segments.");
    if (segments.reduce((n, s) => n + s.text.length, 0) > 20_000) return jsonError("Script is too long (max ~20k characters).");
    return Response.json({ items: await scriptPointers(segments.slice(0, 12)) });
  } catch (e) {
    return handleError(e);
  }
}
