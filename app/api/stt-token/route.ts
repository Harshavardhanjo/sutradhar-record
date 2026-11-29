import { z } from "zod";
import { limit } from "@/lib/ratelimit";
import { recordSpend, STT_SESSION_USD } from "@/lib/budget";
import { cleanKeyterms, deepgramKeyFallbackEnabled, mintDeepgram, mintElevenLabs, sttConfig } from "@/lib/stt/server";
import { budgetGate, handleError, jsonError, readJson } from "../_util";

export const dynamic = "force-dynamic";

const SttIn = z.object({
  provider: z.enum(["deepgram", "elevenlabs", "webspeech"]).optional(),
  keyterms: z.array(z.unknown()).max(200).optional(), // cleaned and capped to 40 × 40 chars by cleanKeyterms
  // N1: "ta-en" Tanglish (default) · "hi-en" Hinglish · "en" English · "ta" Tamil only (lib/stt/server.ts maps them)
  languageHint: z.enum(["ta-en", "hi-en", "en", "ta"]).optional(),
  mode: z.enum(["grant", "key"]).optional(),
});

// Returns a short-lived token + websocket URL for the browser. The API key never leaves the server.
export async function POST(req: Request) {
  const limited = limit(req, "stt");
  if (limited) return limited;
  const busy = budgetGate();
  if (busy) return busy;
  try {
    const body = await readJson(req, 16_000, SttIn);
    const cfg = sttConfig();
    const provider = body.provider && cfg.available.includes(body.provider) ? body.provider : cfg.provider;
    const keyterms = cleanKeyterms(body.keyterms);
    const lang = body.languageHint ?? "ta-en";
    if (provider === "deepgram") {
      // Cost review F4 / issues L9: the temp-project-key fallback needs an admin-scoped server key and mints
      // a real project key per call. Off unless the server opts in with DEEPGRAM_KEY_FALLBACK=1.
      if (body.mode === "key" && !deepgramKeyFallbackEnabled()) return jsonError("Couldn't start transcription. Try again.", 503);
      const r = await mintDeepgram(keyterms, lang, body.mode === "key" ? "key" : "grant");
      recordSpend(STT_SESSION_USD);
      return Response.json(r);
    }
    if (provider === "elevenlabs") {
      const r = await mintElevenLabs(keyterms, lang);
      recordSpend(STT_SESSION_USD);
      return Response.json(r);
    }
    return Response.json({ provider: "webspeech" });
  } catch (e) {
    return handleError(e);
  }
}
