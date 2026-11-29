// Server-side STT token minting (FOUNDATION §6.2 option 1: client connects directly
// with a short-lived token). Endpoints verified 2026-11-28, see DECISIONS.md.

export type SttProviderId = "deepgram" | "elevenlabs" | "webspeech";

export function sttConfig(): { provider: SttProviderId; available: SttProviderId[] } {
  const available: SttProviderId[] = [];
  if (process.env.DEEPGRAM_API_KEY) available.push("deepgram");
  if (process.env.ELEVENLABS_API_KEY) available.push("elevenlabs");
  available.push("webspeech");
  const wanted = (process.env.STT_PROVIDER ?? "").toLowerCase() as SttProviderId;
  const provider = available.includes(wanted) ? wanted : available[0];
  return { provider, available };
}

export function cleanKeyterms(terms: unknown): string[] {
  if (!Array.isArray(terms)) return [];
  const out: string[] = [];
  for (const t of terms) {
    if (typeof t !== "string") continue;
    const s = t.replace(/[^\p{L}\p{N} .\/-]/gu, "").trim().slice(0, 40);
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= 40) break;
  }
  return out;
}

let dgProjectId: string | null = null;

/**
 * The "key" fallback below is off by default (cost review F4, issues L9): it needs a Deepgram key with admin
 * keys:write scope and creates a project key on every call. The bearer grant is verified working (DECISIONS,
 * 28 Nov). Set DEEPGRAM_KEY_FALLBACK=1 on the server only if the grant ever stops working.
 */
export function deepgramKeyFallbackEnabled() {
  return process.env.DEEPGRAM_KEY_FALLBACK === "1";
}

/**
 * mode "grant" (default): short-lived JWT from /v1/auth/grant, browser uses subprotocol ['bearer', jwt].
 * mode "key": fallback — a 60 s temporary project key (POST /v1/projects/{id}/keys with
 * time_to_live_in_seconds), browser uses the documented subprotocol ['token', key].
 */
export async function mintDeepgram(keyterms: string[], languageHint: string, mode: "grant" | "key" = "grant") {
  const auth = { Authorization: `Token ${process.env.DEEPGRAM_API_KEY}`, "Content-Type": "application/json" };
  let token: string;
  let scheme: "bearer" | "token";
  if (mode === "key") {
    if (!deepgramKeyFallbackEnabled()) throw new Error("deepgram key fallback is disabled");
    if (!dgProjectId) {
      const pr = await fetch("https://api.deepgram.com/v1/projects", { headers: auth });
      if (!pr.ok) throw new Error(`deepgram projects ${pr.status}`);
      dgProjectId = ((await pr.json()) as { projects: { project_id: string }[] }).projects[0]?.project_id ?? null;
      if (!dgProjectId) throw new Error("no deepgram project");
    }
    const kr = await fetch(`https://api.deepgram.com/v1/projects/${dgProjectId}/keys`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ comment: "sutradhar-record temp", scopes: ["usage:write"], time_to_live_in_seconds: 60 }),
    });
    if (!kr.ok) throw new Error(`deepgram temp key ${kr.status}: ${(await kr.text()).slice(0, 200)}`);
    token = ((await kr.json()) as { key: string }).key;
    scheme = "token";
  } else {
    const res = await fetch("https://api.deepgram.com/v1/auth/grant", { method: "POST", headers: auth, body: JSON.stringify({ ttl_seconds: 60 }) });
    if (!res.ok) throw new Error(`deepgram grant ${res.status}: ${(await res.text()).slice(0, 200)}`);
    token = ((await res.json()) as { access_token: string }).access_token;
    scheme = "bearer";
  }
  const p = new URLSearchParams({
    model: "nova-3",
    interim_results: "true",
    endpointing: "150",
    utterance_end_ms: "1000",
    smart_format: "true",
    punctuate: "true",
    encoding: "linear16",
    sample_rate: "16000",
    channels: "1",
  });
  if (languageHint === "en") p.set("language", "en");
  else if (languageHint === "ta") p.set("language", "ta");
  else {
    // Code-switching (Nova-3 multi includes Tamil). Default: Tamil + English ("ta-en").
    p.set("language", "multi");
    const hints = languageHint === "hi-en" ? ["hi", "en"] : ["ta", "en"];
    for (const h of hints) p.append("language_hint", h);
  }
  for (const k of keyterms) p.append("keyterm", k);
  return { provider: "deepgram" as const, token, scheme, url: `wss://api.deepgram.com/v1/listen?${p}` };
}

export async function mintElevenLabs(keyterms: string[], languageHint: string) {
  const res = await fetch(
    "https://api.elevenlabs.io/v1/single-use-token/realtime_scribe?max_session_duration_seconds=900",
    { method: "POST", headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY ?? "" } },
  );
  if (!res.ok) throw new Error(`elevenlabs token ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = (await res.json()) as { token: string };
  const p = new URLSearchParams({
    token: j.token,
    model_id: "scribe_v3_live",
    audio_format: "pcm_16000",
    commit_strategy: "vad",
    include_timestamps: "true",
  });
  if (languageHint === "en") p.set("language_code", "en");
  else {
    p.set("multilang_mode", "true");
  }
  for (const k of keyterms.slice(0, 50)) p.append("keyterms", k);
  return { provider: "elevenlabs" as const, token: j.token, url: `wss://api.elevenlabs.io/v1/speech-to-text/realtime?${p}` };
}
