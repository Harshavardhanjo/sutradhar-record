import { limit } from "@/lib/ratelimit";
import { planBeats } from "@/lib/llm/services";
import type { Beat, MustSayItem } from "@/lib/types";
import { handleError, jsonError, readJson } from "../_util";

export const maxDuration = 45;

export async function POST(req: Request) {
  const limited = limit(req, "llm");
  if (limited) return limited;
  try {
    const body = await readJson<{
      idea: string;
      items: MustSayItem[];
      placement?: string;
      previous?: { beats: Beat[]; integrationDraft?: string };
      instruction?: string;
    }>(req);
    if (!body.idea?.trim()) return jsonError("Tell us your video idea first.");
    return Response.json(await planBeats(body));
  } catch (e) {
    return handleError(e);
  }
}
