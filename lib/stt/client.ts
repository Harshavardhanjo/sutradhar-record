"use client";
// Streaming STT adapter (FOUNDATION §6.1). Providers: Deepgram (default), ElevenLabs
// Scribe v3 Live, and the browser's Web Speech API as a no-key fallback.

import type { TranscriptSegment, Word } from "../types";
import { toLatin } from "../match/translit";

/** Latin-script copy for display and matching; the provider's raw text is kept in rawText. */
function latinize(s: TranscriptSegment): TranscriptSegment {
  const text = toLatin(s.text);
  if (text === s.text && !s.words?.some((w) => toLatin(w.w) !== w.w)) return s;
  return { ...s, rawText: s.text, text, words: s.words?.map((w) => ({ ...w, w: toLatin(w.w) })) };
}

export type SttProvider = "deepgram" | "elevenlabs" | "webspeech" | "sim";

export interface SttSession {
  readonly provider: SttProvider;
  /** performance.now() when the first audio frame was sent (t=0 for segment times) */
  readonly startedAt: number;
  start(stream: MediaStream, opts: { languageHint: "ta-en" | "en" | "ta" | string }): Promise<void>;
  onPartial(cb: (seg: TranscriptSegment) => void): void;
  onFinal(cb: (seg: TranscriptSegment) => void): void;
  onError(cb: (msg: string) => void): void;
  onLevel(cb: (level: number) => void): void;
  stop(): Promise<TranscriptSegment[]>;
}

abstract class Base {
  protected partialCbs: ((s: TranscriptSegment) => void)[] = [];
  protected finalCbs: ((s: TranscriptSegment) => void)[] = [];
  protected errorCbs: ((m: string) => void)[] = [];
  protected levelCbs: ((l: number) => void)[] = [];
  protected finals: TranscriptSegment[] = [];
  protected seq = 0;
  startedAt = 0;
  onPartial(cb: (s: TranscriptSegment) => void) {
    this.partialCbs.push(cb);
  }
  onFinal(cb: (s: TranscriptSegment) => void) {
    this.finalCbs.push(cb);
  }
  onError(cb: (m: string) => void) {
    this.errorCbs.push(cb);
  }
  onLevel(cb: (l: number) => void) {
    this.levelCbs.push(cb);
  }
  protected emitPartial(s0: TranscriptSegment) {
    const s = latinize(s0);
    for (const c of this.partialCbs) c(s);
  }
  protected emitFinal(s0: TranscriptSegment) {
    if (!s0.text.trim()) return;
    const s = latinize(s0);
    this.finals.push(s);
    for (const c of this.finalCbs) c(s);
  }
  protected emitError(m: string) {
    for (const c of this.errorCbs) c(m);
  }
  protected emitLevel(l: number) {
    for (const c of this.levelCbs) c(l);
  }
}

/** Mic → 16 kHz mono Int16 PCM chunks via AudioWorklet. */
class PcmCapture {
  ctx?: AudioContext;
  node?: AudioWorkletNode;
  src?: MediaStreamAudioSourceNode;
  async start(stream: MediaStream, onChunk: (pcm: ArrayBuffer, level: number) => void) {
    let ctx: AudioContext;
    try {
      ctx = new AudioContext({ sampleRate: 16000 });
    } catch {
      ctx = new AudioContext();
    }
    this.ctx = ctx;
    await ctx.audioWorklet.addModule("/pcm-worklet.js");
    if (ctx.state === "suspended") await ctx.resume();
    const audioOnly = new MediaStream(stream.getAudioTracks());
    this.src = ctx.createMediaStreamSource(audioOnly);
    this.node = new AudioWorkletNode(ctx, "pcm-worklet");
    this.node.port.onmessage = (e) => onChunk(e.data.pcm, e.data.level);
    this.src.connect(this.node);
    // Some browsers only pull audio through nodes connected to the destination; keep it silent.
    const mute = ctx.createGain();
    mute.gain.value = 0;
    this.node.connect(mute).connect(ctx.destination);
  }
  async stop() {
    try {
      this.src?.disconnect();
      this.node?.disconnect();
    } catch {}
    try {
      await this.ctx?.close();
    } catch {}
  }
}

type TokenResp = { provider: SttProvider; token?: string; url?: string; scheme?: "bearer" | "token" };

async function getToken(provider: SttProvider | undefined, keyterms: string[], languageHint: string, mode?: "grant" | "key"): Promise<TokenResp> {
  const res = await fetch("/api/stt-token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ provider, keyterms, languageHint, mode }),
  });
  const j = await res.json();
  if (!res.ok) throw new Error(j.error ?? "Couldn't start transcription");
  return j as TokenResp;
}

function openSocket(url: string, protocols?: string[]): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = protocols ? new WebSocket(url, protocols) : new WebSocket(url);
    ws.binaryType = "arraybuffer";
    const t = setTimeout(() => {
      try {
        ws.close();
      } catch {}
      reject(new Error("Transcription connection timed out"));
    }, 8000);
    ws.onopen = () => {
      clearTimeout(t);
      resolve(ws);
    };
    ws.onerror = () => {
      clearTimeout(t);
      reject(new Error("Couldn't connect to transcription"));
    };
  });
}

// ---------------- Deepgram ----------------

type DgWord = { word: string; punctuated_word?: string; start: number; end: number; confidence: number };
type DgResults = {
  type: "Results";
  is_final: boolean;
  start: number;
  duration: number;
  channel: { alternatives: { transcript: string; confidence: number; words: DgWord[]; languages?: string[] }[] };
};

class DeepgramSession extends Base implements SttSession {
  readonly provider = "deepgram" as const;
  private ws?: WebSocket;
  private cap = new PcmCapture();
  private keepAlive?: ReturnType<typeof setInterval>;
  private closed?: Promise<void>;
  constructor(
    private tok: { token: string; url: string; scheme?: "bearer" | "token" },
    private retry?: () => Promise<{ token: string; url: string; scheme?: "bearer" | "token" }>,
  ) {
    super();
  }

  async start(stream: MediaStream) {
    let ws: WebSocket;
    try {
      ws = await openSocket(this.tok.url, [this.tok.scheme ?? "bearer", this.tok.token]);
    } catch (e) {
      // Bearer JWT auth isn't in Deepgram's docs; fall back to a temporary key with ['token', key].
      if (!this.retry) throw e;
      const t = await this.retry();
      ws = await openSocket(t.url, [t.scheme ?? "token", t.token]);
    }
    this.ws = ws;
    this.closed = new Promise((res) => ws.addEventListener("close", () => res()));
    ws.onmessage = (e) => this.handle(e.data);
    ws.onclose = (e) => {
      if (e.code !== 1000 && e.code !== 1005) this.emitError(`Transcription closed (${e.code}${e.reason ? `: ${e.reason}` : ""})`);
    };
    ws.onerror = () => this.emitError("Transcription connection error");
    let first = true;
    await this.cap.start(stream, (pcm, level) => {
      if (first) {
        this.startedAt = performance.now();
        first = false;
      }
      this.emitLevel(level);
      if (ws.readyState === WebSocket.OPEN) ws.send(pcm);
    });
    this.keepAlive = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "KeepAlive" }));
    }, 4000);
  }

  private handle(data: unknown) {
    if (typeof data !== "string") return;
    let m: { type: string; description?: string };
    try {
      m = JSON.parse(data);
    } catch {
      return;
    }
    if (m.type === "Error") {
      this.emitError(m.description ?? "Transcription error");
      return;
    }
    if (m.type !== "Results") return;
    const r = m as unknown as DgResults;
    const alt = r.channel?.alternatives?.[0];
    if (!alt) return;
    const words: Word[] = (alt.words ?? []).map((w) => ({
      w: w.punctuated_word ?? w.word,
      startMs: Math.round(w.start * 1000),
      endMs: Math.round(w.end * 1000),
      conf: w.confidence,
    }));
    const seg: TranscriptSegment = {
      id: `dg${this.seq++}`,
      text: words.length ? words.map((w) => w.w).join(" ") : alt.transcript,
      startMs: Math.round(r.start * 1000),
      endMs: Math.round((r.start + r.duration) * 1000),
      words,
      confidence: alt.confidence,
      lang: alt.languages?.join(","),
      isFinal: r.is_final,
    };
    if (r.is_final) this.emitFinal(seg);
    else this.emitPartial(seg);
  }

  async stop() {
    await this.cap.stop();
    if (this.keepAlive) clearInterval(this.keepAlive);
    const ws = this.ws;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "Finalize" }));
      ws.send(JSON.stringify({ type: "CloseStream" }));
      await Promise.race([this.closed, new Promise((r) => setTimeout(r, 2500))]);
      try {
        ws.close(1000);
      } catch {}
    }
    return this.finals;
  }
}

// ---------------- ElevenLabs Scribe v3 Live ----------------

function b64(buf: ArrayBuffer) {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

type ElMsg = {
  message_type: string;
  text?: string;
  error?: string;
  language_code?: string;
  words?: { text: string; start: number; end: number; type: string; logprob?: number }[];
};

class ElevenLabsSession extends Base implements SttSession {
  readonly provider = "elevenlabs" as const;
  private ws?: WebSocket;
  private cap = new PcmCapture();
  private sentMs = 0;
  private lastCommitted?: () => void;
  constructor(private tok: { url: string }) {
    super();
  }

  async start(stream: MediaStream) {
    const ws = await openSocket(this.tok.url);
    this.ws = ws;
    ws.onmessage = (e) => this.handle(e.data);
    ws.onclose = (e) => {
      if (e.code !== 1000 && e.code !== 1005) this.emitError(`Transcription closed (${e.code})`);
    };
    let first = true;
    await this.cap.start(stream, (pcm, level) => {
      if (first) {
        this.startedAt = performance.now();
        first = false;
      }
      this.emitLevel(level);
      this.sentMs += 100;
      if (ws.readyState === WebSocket.OPEN)
        ws.send(JSON.stringify({ message_type: "input_audio_chunk", audio_base_64: b64(pcm), commit: false, sample_rate: 16000 }));
    });
  }

  private handle(data: unknown) {
    if (typeof data !== "string") return;
    let m: ElMsg;
    try {
      m = JSON.parse(data);
    } catch {
      return;
    }
    if (m.message_type === "partial_transcript" && m.text) {
      this.emitPartial({ id: `el-p${this.seq}`, text: m.text, startMs: this.sentMs, endMs: this.sentMs, isFinal: false });
    } else if (m.message_type === "committed_transcript_with_timestamps") {
      const words: Word[] = (m.words ?? [])
        .filter((w) => w.type === "word" && w.text.trim())
        .map((w) => ({
          w: w.text.trim(),
          startMs: Math.round(w.start * 1000),
          endMs: Math.round(w.end * 1000),
          conf: w.logprob !== undefined ? Math.exp(w.logprob) : undefined,
        }));
      const text = words.length ? words.map((w) => w.w).join(" ") : (m.text ?? "");
      this.emitFinal({
        id: `el${this.seq++}`,
        text,
        startMs: words[0]?.startMs ?? this.sentMs,
        endMs: words[words.length - 1]?.endMs ?? this.sentMs,
        words,
        lang: m.language_code,
        isFinal: true,
      });
      this.lastCommitted?.();
    } else if (m.message_type && /error|exceeded|limited|overflow|exhausted|invalid/.test(m.message_type)) {
      this.emitError(m.error ?? m.message_type);
    }
  }

  async stop() {
    await this.cap.stop();
    const ws = this.ws;
    if (ws && ws.readyState === WebSocket.OPEN) {
      const done = new Promise<void>((r) => (this.lastCommitted = r));
      ws.send(
        JSON.stringify({ message_type: "input_audio_chunk", audio_base_64: b64(new ArrayBuffer(3200)), commit: true, sample_rate: 16000 }),
      );
      await Promise.race([done, new Promise((r) => setTimeout(r, 2500))]);
      try {
        ws.close(1000);
      } catch {}
    }
    return this.finals;
  }
}

// ---------------- Web Speech API fallback ----------------

type SRResult = { isFinal: boolean; 0: { transcript: string; confidence: number } };
type SR = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<SRResult> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
};

export function webSpeechSupported() {
  if (typeof window === "undefined") return false;
  const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
  return !!(w.SpeechRecognition || w.webkitSpeechRecognition);
}

class WebSpeechSession extends Base implements SttSession {
  readonly provider = "webspeech" as const;
  private rec?: SR;
  private running = false;
  private lastFinalEnd = 0;
  private cap = new PcmCapture();

  async start(stream: MediaStream, opts: { languageHint: string }) {
    const w = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) throw new Error("This browser has no built-in speech recognition. Please use Chrome.");
    this.startedAt = performance.now();
    // level meter only (Web Speech captures the mic itself)
    this.cap.start(stream, (_p, level) => this.emitLevel(level)).catch(() => {});
    const rec = new Ctor();
    // "ta" → Tamil (transliterated to Latin afterwards); Tanglish/English → en-IN
    rec.lang = opts.languageHint === "ta" ? "ta-IN" : "en-IN";
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e) => {
      const now = performance.now() - this.startedAt;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const text = r[0].transcript.trim();
        if (!text) continue;
        const seg: TranscriptSegment = {
          id: `ws${this.seq}`,
          text,
          // No timestamps from Web Speech: estimate from arrival time (~0.4 s per word).
          startMs: Math.round(Math.max(this.lastFinalEnd, now - text.split(/\s+/).length * 400)),
          endMs: Math.round(now),
          confidence: r[0].confidence,
          isFinal: r.isFinal,
        };
        if (r.isFinal) {
          this.seq++;
          this.lastFinalEnd = seg.endMs;
          this.emitFinal(seg);
        } else this.emitPartial(seg);
      }
    };
    rec.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      this.emitError(`Speech recognition: ${e.error}`);
    };
    rec.onend = () => {
      // Chrome stops after silence; restart while recording.
      if (this.running)
        try {
          rec.start();
        } catch {}
    };
    this.rec = rec;
    this.running = true;
    rec.start();
  }

  async stop() {
    this.running = false;
    try {
      this.rec?.stop();
    } catch {}
    await this.cap.stop();
    await new Promise((r) => setTimeout(r, 600));
    return this.finals;
  }
}

// ---------------- Simulated (dev/testing: ?sim=1) ----------------

/** Replays scripted lines in real time as partials then finals. No audio is sent anywhere. */
export class SimSession extends Base implements SttSession {
  readonly provider = "sim" as const;
  private timers: ReturnType<typeof setTimeout>[] = [];
  constructor(private lines: string[], private wordMs = 330) {
    super();
  }
  async start() {
    this.startedAt = performance.now();
    let t = 800;
    this.lines.forEach((line, k) => {
      const words = line.split(/\s+/);
      const start = t;
      words.forEach((_, j) => {
        this.timers.push(
          setTimeout(() => this.emitPartial({ id: `sim-p${k}`, text: words.slice(0, j + 1).join(" "), startMs: start, endMs: start + (j + 1) * this.wordMs, isFinal: false }), start + (j + 1) * this.wordMs),
        );
      });
      const end = start + words.length * this.wordMs;
      const seg: TranscriptSegment = {
        id: `sim${k}`,
        text: line,
        startMs: start,
        endMs: end,
        words: words.map((w, j) => ({ w, startMs: start + j * this.wordMs, endMs: start + (j + 1) * this.wordMs })),
        isFinal: true,
      };
      this.timers.push(setTimeout(() => this.emitFinal(seg), end + 300));
      t = end + 900;
    });
    this.timers.push(setInterval(() => this.emitLevel(Math.random() * 0.3), 200) as unknown as ReturnType<typeof setTimeout>);
  }
  async stop() {
    for (const t of this.timers) clearTimeout(t as unknown as number), clearInterval(t as unknown as number);
    return this.finals;
  }
}

export const SIM_TAKE = [
  "Hey everyone, welcome back.",
  "This video is sponsored by NimbuFresh.",
  "In this heat this is what I drink, it's sugar-free and it has electrolytes for summer heat.",
  "The link is in the description, nimbufresh dot example slash creator.",
  "Okay, back to the story.",
];
/** Follows the demo script (lib/demo.ts DEMO_SCRIPT), skipping one story pointer and the promo code. */
export const SIM_SCRIPT_TAKE = [
  "Hey everyone, it's 40 degrees outside and I'm heading to cricket practice.",
  "Today I'll show you how I stay fit in this heat.",
  "So every morning at 6 I do two hours of batting in the nets.",
  "And last week I actually felt dizzy at practice because I was dehydrated.",
  "Quick break, this video is sponsored by NimbuFresh.",
  "After practice this is what I drink, it's sugar-free and it has electrolytes for summer heat.",
  "The link is in the description, nimbufresh dot example slash creator.",
  "Tell me your summer routine in the comments.",
  "And subscribe, my match day vlog is coming next week.",
  "See you in the next one, and stay hydrated.",
];
export const SIM_PICKUP = ["One more thing, use code NIMBU20 for twenty percent off."];
/** Part-by-part sim (the chai-machine demo, lib/chai.ts): per part, [first take, retake]. The first review take
 *  skips a point and the first sponsor take says the code wrong, so the verdicts have something to catch. */
export const SIM_PARTS: Record<string, string[][]> = {
  s1: [["Okay. We need to talk about the chai machine.", "Today I'm reviewing the most dangerous thing in my office.", "It's the chai machine, and honestly nobody has ever cleaned it."]],
  s2: [
    ["So, the review.", "This machine makes about four hundred cups a day.", "And everyone swears they never use it."],
    ["So, the review.", "This machine makes about four hundred cups a day.", "And everyone swears they never use it.", "And honestly, it has heard every secret in this office."],
  ],
  s3: [
    ["Quick break, this video is sponsored by ChaiGPT.", "It answers every question with a chai recipe.", "Use code CHAI 24 for forty two percent off.", "The link is in the description, chai gpt dot example slash on cue."],
    ["Quick break, this video is sponsored by ChaiGPT.", "It answers every question with a chai recipe.", "Use code CHAI 42 for forty two percent off.", "The link is in the description, chai gpt dot example slash on cue."],
  ],
  s4: [["Comment your worst office chai story below.", "And subscribe before the chai machine finds you."]],
};

/** Create a session for the configured (or requested) provider. */
export async function createSttSession(opts: { provider?: SttProvider; keyterms: string[]; languageHint: string }): Promise<SttSession> {
  const tok = await getToken(opts.provider, opts.keyterms, opts.languageHint);
  if (tok.provider === "deepgram" && tok.token && tok.url)
    return new DeepgramSession({ token: tok.token, url: tok.url, scheme: tok.scheme }, async () => {
      const t = await getToken("deepgram", opts.keyterms, opts.languageHint, "key");
      if (!t.token || !t.url) throw new Error("Couldn't start transcription");
      return { token: t.token, url: t.url, scheme: t.scheme };
    });
  if (tok.provider === "elevenlabs" && tok.url) return new ElevenLabsSession({ url: tok.url });
  return new WebSpeechSession();
}

/** Keyterms for STT boosting from a checklist. */
export function keytermsFor(items: { matchMode: string; textRequired: string; aliases: string[] }[]) {
  const out: string[] = [];
  for (const i of items) {
    if (i.matchMode !== "exact") continue;
    for (const t of [i.textRequired, ...i.aliases]) if (t.length <= 40) out.push(t);
  }
  return out;
}
