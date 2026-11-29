# Live guidance during the shoot: latency research and design (29 Nov 2026)

**Goal (from the user):** while you record, the AI knows which segment of *your* script you're in, notices when you drift, tells you when it's brand time, and ticks your pointers, with as little delay as possible. Post-shoot editing comes later.

## Where the delay comes from (one pointer, from the moment you finish saying it)

| Stage | Before | Now | How |
|---|---|---|---|
| Speech → interim text (Deepgram) | ~1 s | ~1 s | Interim results arrive about every 1 s (Deepgram docs). This is the hard floor for anything shown from in-progress speech. |
| Speech → final text | endpointing 300 ms + model | endpointing **150 ms** | Final text arrives sooner after each pause. |
| Your own script pointers | Claude judge: 2–4 s wait + 1.5–3.3 s call | **local word match on final text** | No network call. Sim median **+0.3 s** after the final text; with real Deepgram, expect ~1 s after you finish the line. |
| "Hearing it" preview | codes and names only | **also script pointers**, from interim text | A pulsing "…" appears as soon as interim text matches. It never shows ✓. |
| Brand must-says / meaning lines (Claude Haiku 5.5) | thinking on: **p50 3.3 s** (max 4.0 s) | thinking **off**: **p50 1.7 s** (max 3.1 s); full eval: judge p50 1.4 s, words→✓ p50 1.7 s (was 2.6 s), semantic 30/30 (simulated ASR transcripts) | Measured with `scripts/judge-latency.ts`, 8 calls each. Accuracy held: 8/8 correct with thinking off, vs 7/8 on. |
| Judge cadence | every 4 s | every 2–2.5 s | It also gets fewer items, because script pointers no longer go to it. |
| Which segment you're in | — | **local, every partial (~1 s)** | IDF word overlap with your script; no network call. |

**Rule kept:** a ✓ only ever comes from final text with a verbatim quote. A local script match needs ≥ 75% of the pointer's content words, or all of them for short pointers. Unrelated speech that shares a word or two does not tick (`npm run selftest` has this test).

## Options checked and not taken

- **Deepgram Flux** (`/v2/listen`, ~260 ms end-of-turn detection): its multilingual model covers en, es, fr, de, hi, ru, pt, ja, it, nl. **No Tamil**, so it can't serve Tanglish. Revisit if Tamil is added.
- **Sarvam saaras streaming:** Tamil plus a code-mix output mode, but no browser-safe token, so it needs a relay server. A relay adds a network hop, not speed.
- **Judging interim (non-final) text with Claude:** faster on paper, but interim words change, so evidence quotes could stop matching the stored transcript. That breaks the "verbatim evidence" rule. Interim text is used only for the "…" preview and for segment tracking.
- **In-browser embedding model** (e.g. multilingual-e5-small, ~100 MB): too heavy for a ~₹10k Android phone. Word overlap is enough, because people say close to what they wrote.

## Guidance shown during the shoot (script mode)

1. **Now / Next:** a big card for the current segment, its pointers, and the next segment's first cue.
2. **Say next:** the next unsaid pointer in the segment is outlined.
3. **Off script:** if your words haven't matched any part of the script for 20 s, a blue cue appears: "Off script for a bit — back to Story: '…'".
4. **Brand time:**
   - **Up next:** when the segment before the brand segment is done, you see "Up next: ★ Brand — NimbuFresh · NIMBU20 …".
   - **In the brand segment:** "★ Brand time — say: …" lists only what's still unsaid.
   - **After it:** if you move past the brand segment with lines unsaid, a red "Brand segment not finished — still say: NIMBU20" appears.
5. **Silent by default.** An optional "Vibrate cues" setting gives a short buzz on entering the brand segment and when you go off script.
6. **Latency readout** with `?debug=1` (always on in `?sim=1`): "tick +0.3s (script_match) · median +0.3s".

## Still to verify on a real phone

- Real Deepgram timing for Tanglish speech: interim cadence and how soon final text arrives.
- Whether the 20 s off-script threshold feels right while you're improvising.
