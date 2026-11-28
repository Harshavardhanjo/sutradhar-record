import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";

export const MODEL_SMART = "claude-sonnet-5-5"; // brief extraction, final pass, plan
export const MODEL_FAST = "claude-haiku-5-5"; // live judging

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
 * Structured call validated with zod. On validation failure, retries once with the
 * error appended (FOUNDATION §7); then throws LlmError.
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
}): Promise<z.infer<T>> {
  if (!llmAvailable()) throw new LlmError("ANTHROPIC_API_KEY is not set");
  const c = getClient();
  let userMsg = opts.user;
  for (let attempt = 0; attempt < 2; attempt++) {
    const t0 = Date.now();
    const res = await c.messages.parse(
      {
        model: opts.model,
        max_tokens: opts.maxTokens ?? 8000,
        system: opts.system,
        messages: [{ role: "user", content: userMsg }],
        output_config: { format: zodOutputFormat(opts.schema), effort: opts.effort ?? "low" },
        ...(opts.noThinking ? { thinking: { type: "disabled" as const } } : {}),
      },
      { timeout: opts.timeoutMs ?? 60_000 },
    );
    if (process.env.NODE_ENV !== "production" || process.env.LLM_LOG) {
      console.log(
        `[llm] ${opts.label} model=${opts.model} ms=${Date.now() - t0} in=${res.usage.input_tokens} out=${res.usage.output_tokens} stop=${res.stop_reason}`,
      );
    }
    if (res.stop_reason === "refusal") throw new LlmError("The model declined this request.");
    const parsed = opts.schema.safeParse(res.parsed_output);
    if (parsed.success) return parsed.data;
    userMsg = `${opts.user}\n\nYour previous output failed validation: ${parsed.error.message.slice(0, 800)}. Return valid output.`;
  }
  throw new LlmError("Could not get a valid answer from the model. Please try again.");
}
