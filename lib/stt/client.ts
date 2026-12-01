"use client";
// Streaming STT adapter (FOUNDATION §6.1). Providers: Deepgram (default), ElevenLabs
// Scribe v3 Live, and the browser's Web Speech API as a no-key fallback.

import type { TranscriptSegment, Word } from "../types";
import { toLatin } from "../match/translit";
import { capturePush, captureReset } from "../dev/capture";

/** Latin-script copy for display and matching; the provider's raw text is kept in rawText. */
function latinize(s: TranscriptSegment): TranscriptSegment {
  const text = toLatin(s.text);
  if (text === s.text && !s.words?.some((w) => toLatin(w.w) !== w.w)) return s;
  return { ...s, rawText: s.text, text, words: s.words?.map((w) => ({ ...w, w: toLatin(w.w) })) };
}

export type SttProvider = "deepgram" | "elevenlabs" | "webspeech" | "sim";

export interface SttSession {
  readonly provider: SttProvider;
  /** performance.now() of the first audio sample (t=0 for segment times) */
  readonly startedAt: number;
  start(stream: MediaStream, opts: { languageHint: "ta-en" | "en" | "ta" | string }): Promise<void>;
  onPartial(cb: (seg: TranscriptSegment) => void): void;
  onFinal(cb: (seg: TranscriptSegment) => void): void;
  onError(cb: (msg: string) => void): void;
  onLevel(cb: (level: number) => void): void;
  /** Non-fatal status for the creator ("Reconnecting…", "Using the browser's recognition…"); null clears it. */
  onNotice(cb: (msg: string | null) => void): void;
  stop(): Promise<TranscriptSegment[]>;
}

abstract class Base {
  protected partialCbs: ((s: TranscriptSegment) => void)[] = [];
  protected finalCbs: ((s: TranscriptSegment) => void)[] = [];
  protected errorCbs: ((m: string) => void)[] = [];
  protected levelCbs: ((l: number) => void)[] = [];
  protected noticeCbs: ((m: string | null) => void)[] = [];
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
  onNotice(cb: (m: string | null) => void) {
    this.noticeCbs.push(cb);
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
  protected emitNotice(m: string | null) {
    for (const c of this.noticeCbs) c(m);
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
type DgTok = { token: string; url: string; scheme?: "bearer" | "token" };

/** A grant lives 60 s (lib/stt/server.ts); only open a socket with one younger than this. */
const TOKEN_FRESH_MS = 50_000;
/** Deepgram closes a socket after 10 s with no audio; their docs say send KeepAlive every 3–5 s. */
const KEEPALIVE_MS = 3_500;
/** One PCM chunk from public/pcm-worklet.js: 1600 samples at 16 kHz. */
const CHUNK_MS = 100;
/** Audio held while the socket opens or reconnects (60 s ≈ 1.9 MB). Older chunks are dropped first. */
const MAX_QUEUE = 600;

function dgToken(t: TokenResp): DgTok {
  if (!t.token || !t.url) throw new Error("Couldn't start transcription");
  return { token: t.token, url: t.url, scheme: t.scheme };
}

/** Open a Deepgram socket: grant JWT first, then a temporary key (Bearer JWT auth isn't in Deepgram's docs). */
async function connectDeepgram(keyterms: string[], languageHint: string, cached?: { tok: DgTok; at: number }): Promise<WebSocket> {
  const tok = cached && performance.now() - cached.at < TOKEN_FRESH_MS ? cached.tok : dgToken(await getToken("deepgram", keyterms, languageHint));
  try {
    return await openSocket(tok.url, [tok.scheme ?? "bearer", tok.token]);
  } catch {
    const t = dgToken(await getToken("deepgram", keyterms, languageHint, "key"));
    return openSocket(t.url, [t.scheme ?? "token", t.token]);
  }
}

function keepAlive(ws: WebSocket) {
  return setInterval(() => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "KeepAlive" }));
  }, KEEPALIVE_MS);
}

/**
 * Pre-connects STT while the creator is on the setup screen (latency review #1): mints the token and, for
 * Deepgram, opens the socket and keeps it alive, so pressing Record streams audio with no setup delay.
 * Mints are rate-limited (30/hour per IP), so prepare() only mints when there is no live socket.
 */
export class SttPrewarm {
  private resp?: { r: TokenResp; at: number };
  private tok?: { tok: DgTok; at: number };
  private ws?: WebSocket;
  private ka?: ReturnType<typeof setInterval>;
  private pending?: Promise<void>;
  private failures = 0;
  private disposed = false;
  constructor(readonly keyterms: string[], readonly languageHint: string) {}

  get ready() {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  prepare(): Promise<void> {
    if (this.pending) return this.pending;
    if (this.disposed || this.failures >= 3) return Promise.resolve();
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) return Promise.resolve();
    if (this.resp && this.resp.r.provider !== "deepgram" && performance.now() - this.resp.at < TOKEN_FRESH_MS) return Promise.resolve();
    this.pending = (async () => {
      try {
        const r = await getToken(undefined, this.keyterms, this.languageHint);
        this.resp = { r, at: performance.now() };
        if (r.provider !== "deepgram") return;
        this.tok = { tok: dgToken(r), at: performance.now() };
        const ws = await connectDeepgram(this.keyterms, this.languageHint, this.tok);
        if (this.disposed) {
          ws.close(1000);
          return;
        }
        this.ws = ws;
        this.ka = keepAlive(ws);
        ws.addEventListener("close", () => {
          if (this.ws !== ws) return;
          clearInterval(this.ka);
          this.ws = undefined;
        });
        this.failures = 0;
      } catch (e) {
        this.failures++;
        console.warn("STT pre-connect failed", e);
      } finally {
        this.pending = undefined;
      }
    })();
    return this.pending;
  }

  /** Hand over whatever is ready. The caller owns the socket from now on. */
  async claim(): Promise<{ resp?: TokenResp; tok?: { tok: DgTok; at: number }; ws?: WebSocket }> {
    await this.pending;
    const ws = this.ws?.readyState === WebSocket.OPEN ? this.ws : undefined;
    clearInterval(this.ka);
    this.ws = undefined;
    const resp = this.resp && performance.now() - this.resp.at < TOKEN_FRESH_MS ? this.resp.r : undefined;
    const out = { resp, tok: this.tok, ws };
    this.resp = undefined;
    this.tok = undefined;
    return out;
  }

  /**
   * Close the idle socket but stay usable: the next prepare() opens a fresh one. The record page calls this
   * when the setup screen has sat untouched for a while, so an abandoned tab doesn't hold a Deepgram stream
   * open (Deepgram's docs don't say whether idle KeepAlive time is billed; streams count toward the
   * project's concurrency limit either way).
   */
  idle() {
    clearInterval(this.ka);
    const ws = this.ws;
    this.ws = undefined;
    try {
      ws?.close(1000);
    } catch {}
  }

  dispose() {
    this.disposed = true;
    this.idle();
  }
}

/**
 * The live session used for recording. Starts the mic → PCM worklet at once and queues audio until the
 * socket is open, so the opening words are never dropped. Picks the provider from the pre-connect (or a
 * fresh token), falls back to the browser's Web Speech when the token or socket fails (H3), and reconnects
 * once after an abnormal mid-take close, keeping one timeline.
 */
class LiveSession extends Base implements SttSession {
  private current: SttProvider = "deepgram";
  private cap = new PcmCapture();
  private ws?: WebSocket;
  private ka?: ReturnType<typeof setInterval>;
  private closed?: Promise<void>;
  private queue: { i: number; pcm: ArrayBuffer }[] = [];
  private chunkIdx = 0;
  private gotChunk = false;
  private connecting?: Promise<void>;
  private reconnected = false;
  private stopping = false;
  /** stop() has returned: nothing may open a socket or start a delegate after this */
  private stopped = false;
  private delegate?: SttSession;
  private delegateOffset = 0;
  private stream?: MediaStream;
  private languageHint = "ta-en";

  constructor(
    private keyterms: string[],
    private warm?: SttPrewarm,
    private requested?: SttProvider,
  ) {
    super();
  }

  get provider() {
    return this.current;
  }

  async start(stream: MediaStream, opts: { languageHint: string }) {
    this.stream = stream;
    this.languageHint = opts.languageHint;
    // L11: a real t=0 even if no audio chunk ever arrives; refined on the first chunk.
    this.startedAt = performance.now();
    if (process.env.NODE_ENV !== "production") captureReset(); // N7: dev-only clip capture, compiled out of production builds
    try {
      await this.cap.start(stream, (pcm, level) => {
        if (process.env.NODE_ENV !== "production") capturePush(pcm);
        if (!this.gotChunk) {
          this.gotChunk = true;
          // Deepgram's t=0 is the first sample of the first chunk, captured one chunk before it arrives.
          this.startedAt = performance.now() - CHUNK_MS;
        }
        this.emitLevel(level);
        this.push(pcm);
      });
    } catch (e) {
      // The record page handed us the pre-connect; nobody else will close its socket now.
      this.warm?.dispose();
      this.warm = undefined;
      throw e;
    }
    this.connecting = this.connect().finally(() => (this.connecting = undefined));
  }

  private push(pcm: ArrayBuffer) {
    if (this.delegate) return;
    const ws = this.ws;
    const i = this.chunkIdx++;
    if (ws?.readyState === WebSocket.OPEN && !this.queue.length) {
      ws.send(pcm);
      return;
    }
    this.queue.push({ i, pcm });
    if (this.queue.length > MAX_QUEUE) this.queue.shift();
    if (ws?.readyState === WebSocket.OPEN) this.flush(ws);
  }

  private flush(ws: WebSocket) {
    while (this.queue.length && ws.readyState === WebSocket.OPEN) ws.send(this.queue.shift()!.pcm);
  }

  private async connect() {
    try {
      const w = this.warm ? await this.warm.claim() : {};
      if (this.stopping) {
        w.ws?.close(1000);
        return;
      }
      if (w.ws && (!this.requested || this.requested === "deepgram")) return this.attach(w.ws);
      const r = w.resp && (!this.requested || this.requested === w.resp.provider) ? w.resp : await getToken(this.requested, this.keyterms, this.languageHint);
      if (r.provider === "deepgram") {
        const ws = await connectDeepgram(this.keyterms, this.languageHint, { tok: dgToken(r), at: performance.now() });
        if (this.stopping && !this.queue.length) {
          ws.close(1000);
          return;
        }
        return this.attach(ws);
      }
      // Review F3: stop() may have run while the token was in flight; don't start a session nobody will stop.
      if (this.stopping) return;
      if (r.provider === "elevenlabs" && r.url) return this.useDelegate(new ElevenLabsSession({ url: r.url }), null);
      return this.useDelegate(new WebSpeechSession(), null);
    } catch (e) {
      this.fallback((e as Error).message);
    }
  }

  /** Token or socket failed: use the browser's own recognition if it has one (H3). */
  private fallback(why: string) {
    if (this.stopping) return;
    if (webSpeechSupported())
      void this.useDelegate(
        new WebSpeechSession(),
        `Live transcription couldn't connect (${why}). Using the browser's speech recognition instead, which is less accurate for Tamil-English.`,
      );
    else this.emitError(`${why}. Recording continues, but lines can't be ticked live.`);
  }

  private attach(ws: WebSocket) {
    // A socket that opened (or reconnected) after stop() returned would stay open with KeepAlive forever.
    if (this.stopped) {
      try {
        ws.close(1000);
      } catch {}
      return;
    }
    this.current = "deepgram";
    this.ws = ws;
    // Deepgram times are measured from the first audio byte this socket receives.
    const baseMs = (this.queue[0]?.i ?? this.chunkIdx) * CHUNK_MS;
    this.closed = new Promise((res) => ws.addEventListener("close", () => res()));
    ws.onmessage = (e) => this.handle(e.data, baseMs);
    ws.onerror = () => {};
    ws.onclose = (e) => {
      clearInterval(this.ka);
      if (this.ws === ws) this.ws = undefined;
      if (this.stopping || e.code === 1000 || e.code === 1005) return;
      void this.reconnect(`${e.code}${e.reason ? `: ${e.reason}` : ""}`);
    };
    clearInterval(this.ka);
    this.ka = keepAlive(ws);
    this.flush(ws);
  }

  /** Abnormal close mid-take: re-mint and reconnect once; audio queues meanwhile (H3). */
  private async reconnect(code: string) {
    if (this.reconnected) return this.fallback(`Transcription closed (${code})`);
    this.reconnected = true;
    this.emitNotice("Transcription dropped. Reconnecting…");
    try {
      const ws = await connectDeepgram(this.keyterms, this.languageHint);
      if (this.stopping && !this.queue.length) {
        ws.close(1000);
        return;
      }
      this.attach(ws);
      this.emitNotice(null);
    } catch (e) {
      this.fallback((e as Error).message);
    }
  }

  private async useDelegate(d: SttSession, notice: string | null) {
    if (this.stopped) return;
    this.delegate = d;
    this.current = d.provider;
    this.queue = [];
    // the delegate captures the mic itself; one fewer consumer of the mic matters on phones (L10)
    await this.cap.stop();
    d.onPartial((s) => this.emitPartial(this.shift(s)));
    d.onFinal((s) => this.emitFinal(this.shift(s)));
    d.onError((m) => this.emitError(m));
    d.onNotice((m) => this.emitNotice(m));
    d.onLevel((l) => this.emitLevel(l));
    try {
      if (!this.stream) throw new Error("No microphone");
      await d.start(this.stream, { languageHint: this.languageHint });
      // stop() ran while the delegate was starting and may have stopped it too early: stop it again so it
      // can't keep the mic.
      if (this.stopped) {
        await d.stop();
        return;
      }
      this.delegateOffset = Math.round(d.startedAt - this.startedAt);
      if (notice) this.emitNotice(notice);
    } catch (e) {
      this.emitError(`${(e as Error).message}. Recording continues, but lines can't be ticked live.`);
    }
  }

  private shift(s: TranscriptSegment): TranscriptSegment {
    const o = this.delegateOffset;
    if (!o) return s;
    return { ...s, startMs: s.startMs + o, endMs: s.endMs + o, words: s.words?.map((w) => ({ ...w, startMs: w.startMs + o, endMs: w.endMs + o })) };
  }

  private handle(data: unknown, baseMs: number) {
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
      startMs: Math.round(w.start * 1000) + baseMs,
      endMs: Math.round(w.end * 1000) + baseMs,
      conf: w.confidence,
    }));
    const seg: TranscriptSegment = {
      id: `dg${this.seq++}`,
      text: words.length ? words.map((w) => w.w).join(" ") : alt.transcript,
      startMs: Math.round(r.start * 1000) + baseMs,
      endMs: Math.round((r.start + r.duration) * 1000) + baseMs,
      words,
      confidence: alt.confidence,
      lang: alt.languages?.join(","),
      isFinal: r.is_final,
    };
    if (r.is_final) this.emitFinal(seg);
    else this.emitPartial(seg);
  }

  async stop() {
    try {
      return await this.stopNow();
    } finally {
      this.stopped = true;
    }
  }

  private async stopNow() {
    this.stopping = true;
    await this.cap.stop();
    if (this.delegate) {
      await this.delegate.stop();
      return this.finals;
    }
    // A very short take: give a socket that is still opening a moment, so the queued words are heard.
    if (this.connecting && this.queue.length) await Promise.race([this.connecting, new Promise((r) => setTimeout(r, 2500))]);
    // connect() may have set a delegate while we waited (TS narrowed it to undefined above).
    const late = this.delegate as SttSession | undefined;
    if (late) {
      await late.stop();
      return this.finals;
    }
    clearInterval(this.ka);
    const ws = this.ws;
    if (ws && ws.readyState === WebSocket.OPEN) {
      this.flush(ws);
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
    this.startedAt = performance.now(); // L11: a real t=0 even if no chunk arrives
    const ws = await openSocket(this.tok.url);
    this.ws = ws;
    ws.onmessage = (e) => this.handle(e.data);
    ws.onclose = (e) => {
      if (e.code !== 1000 && e.code !== 1005) this.emitError(`Transcription closed (${e.code})`);
    };
    let first = true;
    await this.cap.start(stream, (pcm, level) => {
      if (first) {
        this.startedAt = performance.now() - CHUNK_MS;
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
  private captureRetried = false;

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
      if (e.error === "audio-capture") {
        // L10: some phones (Android Chrome) won't let speech recognition share the mic with the recorder.
        // Free our own extra capture and try once more; if it still fails, say so plainly.
        if (!this.captureRetried) {
          this.captureRetried = true;
          void this.cap.stop();
          return;
        }
        this.running = false;
        this.emitError(
          "This phone won't share the mic between the recording and its speech recognition, so lines can't tick live. The recording continues. Use a laptop in Chrome, or try again later for full ticking.",
        );
        return;
      }
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        this.running = false;
        this.emitError("The browser blocked its speech recognition. The recording continues, but lines can't be ticked live.");
        return;
      }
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
    for (const t of this.timers) {
      clearTimeout(t as unknown as number);
      clearInterval(t as unknown as number);
    }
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
/** Part-by-part sim for the parts the judge shoots in the /try demo (lib/money.ts): per part, [first take, retake].
 *  The first story take skips a point and the first sponsor take says the code wrong, so the verdicts have
 *  something to catch. */
export const SIM_PARTS: Record<string, string[][]> = {
  s3: [
    ["Mistake two, and this one hurts.", "Every time I got a raise, it went straight into spending.", "New phone every single year, and so much more food delivery."],
    [
      "Mistake two, and this one hurts.",
      "Every time I got a raise, it went straight into spending.",
      "New phone every single year, and so much more food delivery.",
      "So now, the day a raise comes in, I save it before I get used to it.",
    ],
  ],
  s4: [
    ["Quick break, this video is sponsored by Paisaurus.", "It rounds up every UPI payment and saves the change for you.", "Use code PAISA 15 for fifty rupees in your first jar.", "The link is in the description, paisaurus dot example slash on cue."],
    ["Quick break, this video is sponsored by Paisaurus.", "It rounds up every UPI payment and saves the change for you.", "Use code PAISA 50 for fifty rupees in your first jar.", "The link is in the description, paisaurus dot example slash on cue."],
  ],
};

/**
 * A live session for the configured (or requested) provider. Returns at once; the token and socket are
 * resolved inside start() while audio is already being captured and queued. Pass a pre-connect from the
 * setup screen to skip the token and socket wait entirely.
 */
export function createSttSession(opts: { provider?: SttProvider; keyterms: string[]; languageHint: string; warm?: SttPrewarm }): SttSession {
  return new LiveSession(opts.keyterms, opts.warm, opts.provider);
}

/**
 * Keyterms for STT boosting from a checklist, plus the right-hand side of mishearings the creator taught with
 * "I said it" (N3: "glow lap" → GlowLab boosts "GlowLab"). Hand-made rows (the demo's nimbo → nimbu) are not
 * sent. Then the creator's own topic labels ("Live ticks", "A 2-day MVP"), as phrases: in the demo shoot (30 Nov)
 * Deepgram heard "live ticks" as "live text / live tech / tics" six times and "MVP" as "MPP" twice, which left
 * "Live ticks" at ? in both 3-minute runs. Brand lines come first so the server's 40-term cap never drops one.
 * Deduplicated. (Deepgram: phrases allowed, ≤ 500 tokens a request, 20–50 terms advised; see DECISIONS.)
 */
export function keytermsFor(
  items: { matchMode: string; textRequired: string; aliases: string[]; short?: string; segmentId?: string; fromScript?: boolean; id?: string }[],
  confusions: { heard?: string; canonical: string; taught?: boolean }[] = [],
) {
  const out: string[] = [];
  const add = (t: string) => t.length <= 40 && !out.some((x) => x.toLowerCase() === t.toLowerCase()) && out.push(t);
  for (const i of items) {
    if (i.matchMode !== "exact") continue;
    for (const t of [i.textRequired, ...i.aliases]) add(t);
  }
  for (const c of confusions) if (c.taught) add(c.canonical.trim());
  for (const i of items) {
    const own = i.matchMode === "semantic" && !!i.segmentId && (i.fromScript ?? /^s\d+-/.test(i.id ?? ""));
    // "Points, not scripts" → "Points not scripts"; a leading article adds nothing ("A 2-day MVP" → "2-day MVP").
    const label = own ? i.short?.replace(/[,;:!?"“”]/g, "").replace(/^(a|an|the)\s+/i, "").trim() : "";
    if (label && label.split(/\s+/).length <= 4) add(label);
  }
  return out;
}
