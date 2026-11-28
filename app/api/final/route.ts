import { limit } from "@/lib/ratelimit";
import { finalPass } from "@/lib/llm/services";
import type { MustSayItem } from "@/lib/types";
import { handleError, readJson } from "../_util";

export const maxDuration = 30;

export async function POST(req: Request) {
  const limited = limit(req, "llm");
  if (limited) return limited;
  try {
    const body = await readJson<{ items: MustSayItem[]; live: Record<string, string>; transcript: string }>(req, 400_000);
    return Response.json(await finalPass(body));
  } catch (e) {
    return handleError(e);
  }
}
