import { limit } from "@/lib/ratelimit";
import { cleanKeyterms, mintDeepgram, mintElevenLabs, sttConfig, type SttProviderId } from "@/lib/stt/server";
import { handleError, readJson } from "../_util";

export const dynamic = "force-dynamic";

// Returns a short-lived token + websocket URL for the browser. The API key never leaves the server.
export async function POST(req: Request) {
  const limited = limit(req, "stt");
  if (limited) return limited;
  try {
    const body = await readJson<{ provider?: SttProviderId; keyterms?: string[]; languageHint?: string; mode?: "grant" | "key" }>(req);
    const cfg = sttConfig();
    const provider = body.provider && cfg.available.includes(body.provider) ? body.provider : cfg.provider;
    const keyterms = cleanKeyterms(body.keyterms);
    const lang = body.languageHint ?? "hi-en";
    if (provider === "deepgram") return Response.json(await mintDeepgram(keyterms, lang, body.mode === "key" ? "key" : "grant"));
    if (provider === "elevenlabs") return Response.json(await mintElevenLabs(keyterms, lang));
    return Response.json({ provider: "webspeech" });
  } catch (e) {
    return handleError(e);
  }
}
