import { z } from "zod";
import { LlmError } from "@/lib/llm/client";
import { busyResponse, emptyTally, overBudget, type CallCtx } from "@/lib/budget";
import { clientIp } from "@/lib/ratelimit";

export function jsonError(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}

/** A request we refuse on its shape or size (cost review F1/F2). */
export class BadRequest extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

export function handleError(e: unknown) {
  if (e instanceof BadRequest) return jsonError(e.message, e.status);
  // The browser gave up (req.signal) and we cancelled the provider call: nobody is listening.
  if ((e as { name?: string })?.name === "APIUserAbortError" || (e as { name?: string })?.name === "AbortError")
    return jsonError("Request was cancelled.", 499);
  console.error(e);
  if (e instanceof LlmError) return jsonError(e.message, 503);
  const status = (e as { status?: number })?.status;
  if (status === 429 || status === 529 || status === 503)
    return jsonError("Demo is busy — try again in a minute.", 503);
  return jsonError("Something went wrong. Please try again.", 500);
}

/**
 * Read a JSON body with a hard size cap (characters), then validate it with zod when a schema is given.
 * Oversized → 413; malformed or out-of-range fields → 400. Nothing reaches a provider unchecked.
 */
export async function readJson<T>(req: Request, maxBytes?: number): Promise<T>;
export async function readJson<S extends z.ZodType>(req: Request, maxBytes: number, schema: S): Promise<z.infer<S>>;
export async function readJson(req: Request, maxBytes = 200_000, schema?: z.ZodType): Promise<unknown> {
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > maxBytes * 4) throw new BadRequest("Request too large.", 413);
  const text = await req.text();
  if (text.length > maxBytes) throw new BadRequest("Request too large.", 413);
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new BadRequest("Request body is not valid JSON.");
  }
  if (!schema) return data;
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new BadRequest(`Request rejected: ${issue?.path.join(".") || "body"} ${issue?.message ?? "is invalid"}.`.slice(0, 200));
  }
  return parsed.data;
}

/** Per-request context for LLM calls: route name (for logs), client IP (hashed in logs) and the abort signal. */
export function callCtx(req: Request, route: string, extra: Pick<CallCtx, "timeoutMs" | "maxRetries"> = {}): CallCtx {
  return { route, ip: clientIp(req), signal: req.signal, tally: emptyTally(), ...extra };
}

/** Daily budget guard (cost review F3): the same "Demo is busy" 503 a provider overload gets. */
export function budgetGate(): Response | null {
  return overBudget() ? busyResponse() : null;
}

// ---------- Shared field caps (cost review F1/F2, issues L7) ----------
// Sizes are generous next to real use (a 5-min take is ≈ 4–6k characters of transcript, estimated)
// and small next to what used to be accepted (300–400k characters per call).

export const str = (max: number) => z.string().max(max);
/** Keep the last `keep` characters; reject anything absurd outright. Used for rolling speech windows. */
export const tail = (keep: number, hardMax = 40_000) =>
  z
    .string()
    .max(hardMax)
    .transform((s) => (s.length > keep ? s.slice(-keep) : s));

/** Cut to `keep` characters instead of failing the request (a long heading must not kill a live take). */
export const clip = (keep: number, hardMax = 20_000) =>
  z
    .string()
    .max(hardMax)
    .transform((s) => (s.length > keep ? s.slice(0, keep) : s));

export const LIMITS = {
  transcriptChars: 20_000,
  itemTextChars: 500,
  maxItems: 100,
  maxBeats: 40, // script mode: one beat per segment
} as const;

/** A checklist item as the client stores it. Only the fields that reach a prompt are capped; others pass through. */
export const ItemIn = z.looseObject({
  id: str(80),
  kind: str(40),
  textRequired: clip(LIMITS.itemTextChars),
  matchMode: str(20),
});
