import { LlmError } from "@/lib/llm/client";

export function jsonError(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}

export function handleError(e: unknown) {
  console.error(e);
  if (e instanceof LlmError) return jsonError(e.message, 503);
  const status = (e as { status?: number })?.status;
  if (status === 429 || status === 529 || status === 503)
    return jsonError("Demo is busy — try again in a minute.", 503);
  return jsonError("Something went wrong. Please try again.", 500);
}

export async function readJson<T>(req: Request, maxBytes = 200_000): Promise<T> {
  const text = await req.text();
  if (text.length > maxBytes) throw new Error("Request too large");
  return JSON.parse(text) as T;
}
