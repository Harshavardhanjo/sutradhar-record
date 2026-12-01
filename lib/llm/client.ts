import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import { logCall, type CallCtx } from "../budget";

export const MODEL_SMART = "claude-sonnet-5-5"; // brief extraction, final pass, plan
// Live judging. Was claude-haiku-5-5; Sonnet 5.5 with thinking off got 31/33 real demo-shoot moments right vs
// Haiku 23/33, at a similar p50 (scripts/judge-model-bench.ts, 2 Dec). Opus 5.5 scored the same at twice the price.
export const MODEL_FAST = "claude-sonnet-5-5";

let client: Anthropic | null = null;
export function llmAvailable() {
  return !!process.env.ANTHROPIC_API_KEY;
}
function getClient() {
  if (!client) client = new Anthropic({ maxRetries: 1 });
  return client;
}

export class LlmError extends Error {}

/**
 * "Thinking off" differs by model: Haiku 5.5 takes `disabled` (effort ≤ high); Sonnet 5.5 rejects `disabled`
 * with a 400 and turns thinking off with `between_tools` instead (effort ≤ high, no other field alongside it).
 */
function thinkingOff(model: string) {
  return model.startsWith("claude-sonnet-5-5") ? ({ type: "between_tools" } as const) : ({ type: "disabled" } as const);
}

/**
 * Structured call validated with zod. On validation failure, retries once with the
 * error appended (FOUNDATION §7); then throws LlmError.
 *
 * Every call logs one JSON line (route, model, tokens incl. cache, ip hash, ms, est. $) and counts
 * toward the daily budget (lib/budget.ts). `ctx.signal` (the route's req.signal) cancels the upstream
 * request when the browser gives up, so an aborted call stops generating (cost review F11).
 */
export async function structured<T extends z.ZodType>(opts: {
  model: string;
  system: string;
  user: string;
  schema: T;
  maxTokens?: number;
  effort?: "low" | "medium" | "high";
  /** Turn thinking off (Haiku 5.5 allows it at effort ≤ high): lowest latency for simple judgements. */
  noThinking?: boolean;
  label: string;
  timeoutMs?: number;
  /** SDK retries on 429/5xx/timeouts. Live calls pass 0: a late answer is useless to the client. */
  maxRetries?: number;
  /** Mark the system prompt as a prompt-cache breakpoint (ephemeral, 5 min). */
  cacheSystem?: boolean;
  ctx?: CallCtx;
}): Promise<z.infer<T>> {
  if (!llmAvailable()) throw new LlmError("ANTHROPIC_API_KEY is not set");
  const c = getClient();
  const route = opts.ctx?.route ?? opts.label;
  let userMsg = opts.user;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (opts.ctx?.signal?.aborted) throw new LlmError("Request was cancelled.");
    const t0 = Date.now();
    const res = await c.messages.parse(
      {
        model: opts.model,
        max_tokens: opts.maxTokens ?? 8000,
        system: opts.cacheSystem ? [{ type: "text", text: opts.system, cache_control: { type: "ephemeral" } }] : opts.system,
        messages: [{ role: "user", content: userMsg }],
        output_config: { format: zodOutputFormat(opts.schema), effort: opts.effort ?? "low" },
        ...(opts.noThinking ? { thinking: thinkingOff(opts.model) } : {}),
      },
      {
        timeout: opts.timeoutMs ?? 60_000,
        ...(opts.maxRetries !== undefined ? { maxRetries: opts.maxRetries } : {}),
        ...(opts.ctx?.signal ? { signal: opts.ctx.signal } : {}),
      },
    );
    const parsed = opts.schema.safeParse(res.parsed_output);
    logCall({ route, model: opts.model, usage: res.usage, ms: Date.now() - t0, ip: opts.ctx?.ip, stop: res.stop_reason, ok: parsed.success, tally: opts.ctx?.tally });
    if (res.stop_reason === "refusal") throw new LlmError("The model declined this request.");
    if (parsed.success) return parsed.data;
    userMsg = `${opts.user}\n\nYour previous output failed validation: ${parsed.error.message.slice(0, 800)}. Return valid output.`;
  }
  throw new LlmError("Could not get a valid answer from the model. Please try again.");
}
