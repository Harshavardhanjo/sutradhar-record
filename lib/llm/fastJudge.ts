// Optional low-latency provider for the LIVE judge only (brief extraction and the final pass stay on Claude).
// JUDGE_PROVIDER=cerebras | groq (+ CEREBRAS_API_KEY / GROQ_API_KEY). Both expose an OpenAI-compatible
// chat-completions API with strict JSON-schema output. Any failure falls back to Claude Haiku.
import { JudgeOut } from "./prompts";
import type { z } from "zod";
import { logCall, type CallCtx } from "../budget";

type Provider = { id: "cerebras" | "groq"; base: string; key: string; model: string };

export function fastJudgeProvider(): Provider | null {
  const want = (process.env.JUDGE_PROVIDER ?? "").toLowerCase();
  if (want === "cerebras" && process.env.CEREBRAS_API_KEY)
    return { id: "cerebras", base: "https://api.cerebras.ai/v1", key: process.env.CEREBRAS_API_KEY, model: process.env.JUDGE_MODEL ?? "gpt-oss-120b" };
  if (want === "groq" && process.env.GROQ_API_KEY)
    return { id: "groq", base: "https://api.groq.com/openai/v1", key: process.env.GROQ_API_KEY, model: process.env.JUDGE_MODEL ?? "openai/gpt-oss-120b" };
  return null;
}

// Hand-written strict schema mirroring JudgeOut (every object closed, every property required).
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["covered", "forbiddenHits", "currentBeatId", "nextItemId"],
  properties: {
    covered: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["itemId", "evidenceQuote", "confidence"],
        properties: { itemId: { type: "string" }, evidenceQuote: { type: "string" }, confidence: { type: "string", enum: ["high", "medium"] } },
      },
    },
    forbiddenHits: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["itemId", "evidenceQuote"],
        properties: { itemId: { type: "string" }, evidenceQuote: { type: "string" } },
      },
    },
    currentBeatId: { type: ["string", "null"] },
    nextItemId: { type: ["string", "null"] },
  },
};

export async function fastJudge(p: Provider, system: string, user: string, timeoutMs = 3000, ctx?: CallCtx): Promise<z.infer<typeof JudgeOut>> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  // Browser gave up → stop the upstream call too (cost review F11).
  const onAbort = () => ctrl.abort();
  ctx?.signal?.addEventListener("abort", onAbort, { once: true });
  const t0 = Date.now();
  try {
    const res = await fetch(`${p.base}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${p.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: p.model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        response_format: { type: "json_schema", json_schema: { name: "judge", strict: true, schema: SCHEMA } },
        reasoning_effort: "low",
        max_completion_tokens: 800,
        temperature: 0,
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`${p.id} ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const j = (await res.json()) as { choices: { message: { content: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
    logCall({
      route: ctx?.route ?? "judge",
      model: `${p.id}/${p.model}`,
      usage: { input_tokens: j.usage?.prompt_tokens, output_tokens: j.usage?.completion_tokens },
      ms: Date.now() - t0,
      ip: ctx?.ip,
      tally: ctx?.tally,
    });
    return JudgeOut.parse(JSON.parse(j.choices[0].message.content));
  } finally {
    clearTimeout(t);
    ctx?.signal?.removeEventListener("abort", onAbort);
  }
}
