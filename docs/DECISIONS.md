# Decisions log

Format: date, decision, why, how to undo.

## 2026-11-28

### Stack and framework
- **Next.js 16.4 (App Router, Turbopack) + Tailwind 4**, scaffolded with create-next-app.
  - **Why:** it's the stack default.
  - Next 16 has breaking changes, so I read `node_modules/next/dist/docs` first: params are Promises and `PageProps`/`LayoutProps` are globals.
- **Cache Components turned off** (create-next-app enables them by default).
  - **Why:** almost every page is client-side and per-user. Boring and reliable beats clever here.
  - **Undo:** set `cacheComponents: true` in `next.config.ts`.
- **Local-first data.** The project JSON lives in `localStorage` and media blobs in IndexedDB. Supabase sync is best-effort (`POST /api/projects`), and Supabase is required only for share pages.
  - **Why:** the demo must work in one click, including in incognito, and keep working if the DB is down.
  - **Undo:** make `lib/store/local.ts` read from the server.
- **All DB access goes through server routes using the service role.** RLS is enabled with no policies, so the anon key can do nothing.
  - **Why:** no auth for the demo, and no secrets in the client.
  - **Undo:** add RLS policies and a client Supabase instance.

### Speech-to-text (provider docs verified 2026-11-28; full notes in the shared session notes, `stt-deepgram-elevenlabs.md`)
- **Default: Deepgram Nova-3 streaming** with `language=multi&language_hint=hi&language_hint=en`, `interim_results`, `endpointing=300`, `smart_format`, and keyterms built from exact items.
  - Token: `POST /v1/auth/grant` with a 60 s TTL. The browser authenticates with WebSocket subprotocol `['bearer', jwt]`.
  - **Not verified:** the docs only show `['token', key]`. The bearer form is backed by Deepgram JS SDK issue #392. **Test it on the first key.**
  - **Fallback:** set `STT_PROVIDER=elevenlabs`.
- **Second provider: ElevenLabs Scribe v3 Live.**
  - `POST /v1/single-use-token/realtime_scribe` (single use, 15 min).
  - `?token=` query auth, which the docs document.
  - `multilang_mode=true`, `pcm_16000`, `commit_strategy=vad`, `include_timestamps=true`.
- **Third, no-key fallback: the browser Web Speech API** (`en-IN` / `hi-IN`).
  - It has no word timestamps (estimated from arrival time) and uses its own mic capture.
  - It keeps the demo alive if the STT keys fail. It is not for judging.
- **Audio capture:** an AudioWorklet resamples to 16 kHz mono Int16 in 100 ms chunks (`public/pcm-worklet.js`). One path serves both providers.
  - **Why:** it avoids the unverified question of whether Deepgram Nova-3 accepts webm.
  - **Undo:** send MediaRecorder chunks to Deepgram without `encoding`.
- **Ruled out for live use:**
  - **Sarvam:** its WebSocket takes only a header key and has no ephemeral token, so the browser can't connect directly. Docs checked by the Director session, notes in `stt-sarvam.md`.
  - **OpenAI realtime transcribe:** possible (`gpt-live-transcribe`, $0.017/min), but about 3× Deepgram's price. Kept as an option, not built.
- **Timestamps:** `offset = sttSession.startedAt (first audio frame) − MediaRecorder start`, both from `performance.now()`. It is added to every segment and word time before matching.

### LLM
- **Models:**
  - `claude-sonnet-5-5` for brief extraction, the final pass and planning;
  - `claude-haiku-5-5` for the live judge.
  - All calls use `effort: "low"` for latency.
- **Structured output** comes from `client.messages.parse` + `zodOutputFormat` (SDK 1.14, zod 4). Each call retries once with the validation error, then shows a friendly error.
- **Verbatim checks run server-side:**
  - in `extractBrief` (sourceQuote vs brief);
  - in `judgeLive` and `finalPass` (evidenceQuote vs transcript);
  - again in `/api/share` before anything is published.
- **Exact items** (codes, URLs, brand names, prices) are **never** changed by the LLM. Only the deterministic matcher ticks them, which keeps "digits are sacred" airtight.
  - The final pass judges only semantic and forbidden items, plus the brand segment.
- **ASCI helpers** are auto-suggested, carry `helper: true` and are removable. Their `sourceQuote` may be empty because they don't come from the brief.
  - The on-screen label item has `nonSpoken: true`. It is shown in exports, not in the HUD.
- **The demo checklist is pre-extracted** (`lib/demo.ts`) so **Try the demo** needs no LLM call.
  - It has **6** required spoken items, because "Link in description" and the URL are split into a semantic CTA and an exact URL, plus 3 forbidden and 1 ASCI label item.
  - SPEC §12 says 5 required items; `DEMO_SCRIPT.md` is updated to match.

### Matcher (SPEC §5)
- **Normalisation order:** lowercase → transliterate Devanagari → strip punctuation (URL `.` and `/` become tokens) → number words to digits → collapse runs of ≥3 single letters → fold spelling (aa→a, ee→i, oo→u, doubled letters → one) → confusion table.
  - Folding is applied to both sides, so "nimboo" equals "nimbu" and "bees" equals "bis".
- **Devanagari transliteration** is a small hand-written mapper (`lib/match/translit.ts`): vowel length dropped, word-final schwa deleted, anusvara → m before labials. Medial schwa deletion is not handled. That's good enough for codes, brand names and number words.
  - **Why:** no dependency, tiny bundle.
- **Number words:**
  - English and Hindi 0–99, sau/hazaar/lakh, "double/triple X", "and/aur" inside numbers.
  - Values that can't combine are concatenated, so "two zero" → 20, "one ninety nine" → 199, "nimbu bees" → "nimbu 20".
  - Hindi lookups use folded keys; English is checked first on the unfolded word.
- **Exact matching:**
  - Normalised Levenshtein ratio on compacted windows (spaces and URL punctuation removed), so "nimbu fresh" = "NimbuFresh".
  - Window sizes n−2..n+2, with an incremental scan over new tokens only.
  - ✓ needs a ratio ≥ 0.92 and identical digits. ? covers 0.75–0.92, or letters match but digits differ (only when a number was actually heard).
  - Forms with a compact length under 4 are dropped, so the alias "nimbu" can't tick the brand.
  - **Phonetic (Double Metaphone) not implemented:** folding plus the confusion table cover the cases we saw. Add it if evals show misses.
- **Forbidden claims** get a deterministic phrase check on their trigger phrases in addition to the LLM judge. A false ⚠ is cheap; a missed one is not.
- **Matcher on the main thread, not a Web Worker:** it costs well under 5 ms per final on a 3-minute transcript. Revisit if phone profiling disagrees.

### UX
- **Stop card appears right away** with live states; the final pass then refines it (4.5 s timeout, so the 5 s budget holds even if the LLM is slow).
- **Pickup** = a new take with `parentTakeId`. Its HUD tracks only the still-missing items. Coverage combines across the main take and its pickups (best status wins, ⚠ always shown).
- **Optional vibration at stop**, off by default (SPEC says silent by default).
- **Proof page audio snippets:** 5 s WAV clips (16 kHz mono) are cut in the browser from a separate audio-only MediaRecorder track. They are uploaded only when the creator ticks the consent box while creating the share link.

## 2026-11-29

### Wispr Flow API as the STT provider: not used (checked 28–29 Nov, official docs only)
Pages read: https://api-docs.wisprflow.ai (quickstart, usage_billing, client_side_auth_basics, generate_access_token, websocket_api, rest_api_transcribe, warm_up_api).

**Access:** "Flow API is only available by exclusive access". The org must be approved by the Flow team (enterprise@wisprflow.ai). No self-serve key and no public pricing; billing is by usage tokens.

**Streaming:** there is a WebSocket API (`/dash/client_ws?client_key=Bearer <JWT>`, short-lived client JWT from `POST /dash/generate_access_token`). But:
- interim results come "roughly every 30 seconds";
- there are no word-level timestamps;
- the output is auto-edited for dictation (filler removal, name fixing), with no documented verbatim mode.

**Hindi/Hinglish:** not stated ("100+ languages").

**Verdict:** not usable for live ticking. It breaks the "verbatim evidence" rule, the timestamps on the timeline, and the ~3 s tick budget. Keep Deepgram (default) and ElevenLabs. If the Flow team grants access, add `wispr` behind the STT adapter only for non-evidence text, e.g. dictating the brief or the plan idea.
- No unofficial SDKs used.
- Building by voice with the Wispr Flow desktop app is separate and unaffected.

### HACKATHON.md overrides
- Working deadline: 29 Nov 11:59 pm IST, submitted ≥ 2 h early.
- Record is the default submission. Track assumption: Small business.
- Hardening added: per-IP rate limits, 5-min recording cap, "demo is busy" errors, a sample take that opens with no API calls, a mic/camera explainer before the browser prompt.

### Deepgram browser auth: verified live (28 Nov, real key)
- WebSocket subprotocol `['bearer', <JWT from /v1/auth/grant>]` returns **101** with the app's full URL (nova-3, multi, hi/en language hints, keyterms). `['token', <JWT>]` returns 401, as reported upstream.
- The temporary-key fallback (`['token', <60 s project key>]`) also works.
- **Test:** a Windows-TTS English clip streamed at real-time pace through `/api/stt-token`, locally and on production.
  - First partial 1.2–1.5 s after audio start (target ≤ 1.5 s); temp-key path 2.8 s.
  - Finals: "This video is sponsored by NimbuFresh. | Use code Nimbu20 for 20% off. | Link in description, nembufresh.example/creator."
  - The keyterm gave the exact brand spelling. "nembufresh" still matches the URL at 0.96.
- **Not yet tested:** real Hinglish speech on a phone.

### Supabase + Anthropic live (28 Nov)
- Supabase uses the **new key format** (`sb_publishable_…` in `SUPABASE_ANON_KEY`, `sb_secret_…` in `SUPABASE_SERVICE_ROLE_KEY`). supabase-js 2.119 accepts both.
  - Verified with `npm run db:check`: server insert/select/delete works, Storage upload works, and the publishable key reads 0 rows (RLS, no policies).
- Migration was run locally over the direct DB host (IPv6 only). `SUPABASE_DB_URL` is **not** set on Vercel.
- **Brief extraction prompt:** "Promo code X for 20% off" no longer yields a separate required `price_offer` item ("20% off"). That item made the brief check fail and would force creators to say the discount. A price item is created only when the brief explicitly asks for it.
- **Share-proof speed:** each recording is now decoded once, not once per clip. Before the fix, creating a link with 6 clips took about 15 s.

## 2026-11-28 (evening): Script mode rework (user request)
**User request:** "while the video is going on … it should know which part of the segment of the script I'm in" and "proactively see if I'm talking about those pointers". The script is the creator's **own**; they decide where the brand segment goes. A script-writing journey comes later (roadmap).

**What changed:**
- **New default flow:** Home → **Record with my script** → `/p/[id]/script`, then Record. The brand brief is optional and attaches to the segment marked ★ Brand. The old brief-only flow still works for older projects.
- **Parser** (`lib/script/parse.ts`, deterministic, no LLM):
  - headings (`HOOK:`, `## Story`, `[Brand]`, ALL CAPS, `Segment 2`) become segments;
  - `- bullets` become pointers;
  - codes and URLs inside pointers become exact items;
  - with no headings, paragraphs become segments.
  - Segments without bullets get pointers from Claude (`/api/script`); each pointer's `sourceQuote` must be verbatim in that segment's text.
- **Live segment tracker** (`lib/match/segments.ts`):
  - Local, no LLM, runs on every partial and final.
  - Matching: IDF-weighted word overlap between the last 16 spoken words (recent words weighted higher) and each segment's script text and pointers.
  - Anti-flicker: forward bias, two consecutive wins plus 4 new words before switching.
  - Extra signals: a meaning-based pointer ticking in a later segment, and tapping a segment chip.
  - The judge's `currentBeatId` is ignored in script mode (`externalBeats`).
- **HUD:**
  - segment strip (✓ done / ! passed with misses / current);
  - big "Now · 2/5 Story" card with that segment's pointers;
  - a "Next:" line;
  - a silent amber toast when you move past a segment with unsaid pointers.
- **Faster feedback:**
  - Exact items show a pulsing **"…" hearing it** state from interim text (`CoverageEngine.peekPartial`). They still ✓ only on finals; never a ✓ from interim.
  - Judge cadence drops from 4 s to 2.5 s (2 s on finals). The judge now sees each segment's script text.
- **Stop card and take log** show which segment each missed or covered pointer belongs to.
- **Demo** is now a Hinglish vlog script (Hook, Story, Brand ★ NimbuFresh, CTA, Outro) with the NimbuFresh must-says in the brand segment.
- **Verified in sim mode, locally:** the tracker followed all 5 segments in order. The skipped story pointer and NIMBU20 were flagged when leaving those segments and on the stop card.

## 2026-11-28 (night): Language switch to English + Tanglish (user request)
**User request:** "I'm not comfortable with Hindi… English and Tamil if possible… you can write Tamil in English." The target is English plus Tamil-English code-mix ("Tanglish"). **Tamil is always shown in Latin script, never Tamil script.** Hindi is no longer the default.

**Speech-to-text** (docs checked 28 Nov):
- **Deepgram Nova-3 stays the default.** Tamil (`ta`) is in both the Nova-3 monolingual list and the 55-language `language=multi` code-switching list, and `language_hint` biases toward a language. The output script for Tamil isn't stated in the docs.
  - New default hint `ta-en` → `language=multi&language_hint=ta&language_hint=en`. `en` → English only; `ta` → Tamil only.
- **ElevenLabs Scribe v3 Live** lists Tamil for batch; realtime Tamil isn't stated. `multilang_mode` writes "each language in its own script", so Tamil would come out in Tamil script; we transliterate.
- **Sarvam saaras:v4 streaming** supports `ta-IN` and a `codemix`/`translit` mode, but there is no browser-safe token (header key only). It would need a relay server. Not built; noted as the upgrade path if Deepgram's Tanglish is weak on real phones.
- **Web Speech fallback:** `en-IN` for Tanglish and English, `ta-IN` for Tamil-only.

**Transliteration:**
- New Tamil → Latin mapper (`transliterateTamil` in `lib/match/translit.ts`), giving Tanglish-style spelling:
  - inherent "a" unless the pulli (்) mark is present;
  - long vowels doubled;
  - ழ → zh;
  - voicing after nasals and between vowels (நிம்பு → nimbu, வீடியோ → veediyo, பண்ணுங்க → pannunga);
  - doubled consonants stay hard (சக்கரை → sakkarai).
- The STT client transliterates every partial and final **at intake** (`latinize`). The display text, matching and evidence quotes are all Latin, so the verbatim rule holds on the stored transcript. The provider's original text is kept in `rawText`.

**Numbers:** Tamil number words added:
- 0–19 and tens, with "-thi" combining forms (irupathi anju = 25);
- nooru (100), irunooru…tholaayiram (200–900), aayiram (1000);
- the hundreds words behave like "<n> hundred".
- Hindi words that are also common English words (do, sat, tin, char, so, no) are no longer read as numbers. The rest of the Hindi lexicon stays (it's free).
- Tamil wins on key collisions.

**Copy and content switched to English with light Tanglish:** UI microcopy, every LLM prompt (spoken forms now use Tamil number words in Latin script), the demo script and seed, the sample take, the sim scripts, and the 10 eval clips. Clip 09 is now Tamil-dominant, in Tamil script. Segment-tracker stopwords now include common Tamil fillers (la, ku, nu, um, dhaan, …).

**Known limits:**
- Merged Tamil compounds written as one word (e.g. "irubaththanju") are not parsed as numbers. Separate words are ("irupathi anju").
- Real Tanglish STT quality is untested on a phone.

## 2026-11-29: Live guidance during the shoot is the product focus (user direction)
The user: helping the creator **during** the shoot comes first. That means knowing the segment, guiding them back when they drift, telling them when it's brand time, at minimum latency. Post-shoot editing and AI-native editing come later.

- **Latency work** is described in `docs/LIVE_LATENCY.md`, with measurements:
  - live judge with thinking off (p50 3.3 s → 1.7 s, accuracy held);
  - own-script pointers ticked locally by word overlap;
  - script pointers also get the "hearing it" preview from interim text;
  - Deepgram endpointing 300 → 150 ms.
- **Guidance cues:** off-script after 20 s ("back to <segment>: <next pointer>"), brand-time cues (up next / now / unfinished), "say next" outline, optional vibration.
- **Brand proof page:** kept as built. It works, and it's a payer and defensibility story for the pitch. No further work on it now; effort goes to live guidance.
- **Rejected for now:** Deepgram Flux (no Tamil), judging interim text with Claude (would break verbatim evidence), an in-browser embedding model (too heavy for cheap phones).

## 2026-11-29: Submission choice
The human chose **Sutradhar Director** as the Round 2 submission. Record is the second product: kept live and stable for the finale and the roadmap. No `submitted-r2` tag in this repo. HACKATHON.md §3, README and SUBMISSION_TEXT are updated to match.

## 2026-11-29: Laptop / big screen first (user direction)
The user: creators record with a camera, and the live feed is pulled into a laptop or bigger screen. Mobile stays supported, but the record screen is built for wide screens first.

- **Camera and mic picker** (⚙ Camera & mic on the record screen): lists webcams, capture cards and virtual cameras, plus mics. Remembered per browser (`sr:devices`). A chosen camera is requested at up to 1080p. An unplugged remembered device falls back to the defaults.
- **Mirror:** preview only (the recording is never mirrored). On by default for selfie or built-in cameras, off for external cameras. Toggleable.
- **Layout ≥1024 px:** camera on the left, uncropped (`object-contain`); a 42vw / max 560 px script panel on the right. The panel shows a 4xl segment title, 2xl pointers and xl cues, readable from a couple of metres. Stop card and permission sheet are centred modals. Phones keep the overlay HUD.
- **Keys:** Space/Enter = start/stop. →/↓/PageDown = next segment, ←/↑/PageUp = previous; presentation clickers send PageUp/PageDown. A manual jump holds for about 12 spoken words before auto-tracking may move back.
- **Other pages** widen on laptops (project pages max-w-3xl, home max-w-2xl). Copy says "this device", not "this phone".

## 2026-11-29: Redesign and rename (user request)
- **User:** "the UI looks like it was developed by Claude… use some skill from the internet" and "the name is very Hindi oriented, rename it".
- **Redesign** following Anthropic's public `frontend-design` skill: paper and index cards for planning, a viewfinder plus cue card for recording, pen-mark status. Details in `docs/DESIGN.md`.
- **Renamed to OnCue** (cue cards; "on cue"). Repo, Vercel project and URL unchanged, so the live link keeps working.

## 2026-11-29: Fixes from the first real session (user's demo run)
**What the logs showed.** The creator improvised a lot.
- 12 lines ✓, including every brand line.
- "Get out of dehydration within fifteen minutes" was correctly flagged ⚠ as a cure claim.
- The CTA ("summon time routine", no "comments") was missed, and the coach line was marked ? even though it was said.

**Fixes:**
- **Own script points vs brand lines.** The live judge and final pass now label each item `YOUR SCRIPT` or `BRAND`.
  - Own points are a reminder: the main idea counts, even with different wording, misheard words or a missing minor detail.
  - Brand lines stay strict.
  - Verbatim quotes are still required for everything.
- **Regression fixture.** The real session is saved as `fixtures/real/2026-11-28-demo.json` and replayed by `npm run eval` (`--real-only` for speed). Result: 16–17 of 17 as expected, with 0 false ✓. "sugarfree" may be ? because "for summer heat" wasn't said; correct for a brand line.
- **Logging.**
  - Each take now syncs `beatEvents`: segment switches with how they happened (auto / complete / manual / hint).
  - It also syncs `timing`: each tick's delay from the end of the words, plus every judge call's duration.
  - Server logs record `[judge] ms=… provider=…` and `[final] ms=…`.
  - `scripts/recent-takes.ts` prints all of this.

## 2026-11-29: Recording screen for a camera on top of the screen (user request)
- **The prompter line** is the most important thing to say next. It's huge (up to ~3.9rem), centred in a band at the very top of the screen, right under the lens, so reading it looks like looking at the camera. It changes to "Brand time", "You're off script, back to …" or "Brand part not finished" when those apply.
- **Slim rails at the screen edges** (laptops): parts of the video on the left, this part's points on the right (struck through when said, highlighter while being heard). The centre of the frame, your face, stays clear. The side panel is gone and the video fills the screen.
- **Auto-advance.** When every required point of the current part is said, it moves to the next part after ~0.9 s by itself (`via: "complete"`). It also starts on part 1 as soon as you press record. Arrow keys and clickers still work.

## 2026-11-29: Faster live judge
- **Check per sentence.** The judge runs right after every final sentence; if a call is still running, the next one queues immediately. The fixed 2–2.5 s cadence is gone.
- **Narrower calls.** In script mode the judge only sees points from the current part, the next part and the brand part.
- **Swappable provider** (`lib/llm/fastJudge.ts`): `JUDGE_PROVIDER=cerebras|groq` with that provider's key. It uses their OpenAI-compatible chat completions with a strict JSON schema, and falls back to Claude Haiku on any error.
  - Research (28 Nov): Cerebras `gpt-oss-120b` ≈ 0.8 s and Groq `gpt-oss-120b` ≈ 1.2 s on Artificial Analysis, vs Haiku 5.5 at 1.4–1.7 s measured.
  - Both need a paid tier for one call every 2 s.
  - Their Tamil-English judgement is unproven. Verified quotes mean the risk is more "?" marks, not false ticks.
  - **Not enabled until benchmarked** with `scripts/judge-latency.ts` and `npm run eval`.

## 2026-11-29: Framing tips while recording (user request)
- **Idea (user):** while vlogging with a phone held out, tell me live to "move the phone a bit" or "move back". Real time, no LLM.
- **Built:** on-device face detection with **MediaPipe Tasks Vision, BlazeFace short-range** (`@mediapipe/tasks-vision` 1.2.3).
  - It's built for selfie and webcam distance, runs in the browser at about 10 checks a second, and costs ~3–7 ms per frame on a Pixel 6 (Google's benchmark). Nothing is uploaded.
  - WASM comes from jsDelivr, pinned to the installed version. The model comes from Google's model storage, with the Hugging Face copy from the docs as a fallback.
- **Rules** (`lib/framing.ts`, unit-tested), computed on the raw camera frame:
  - no face for 1.5 s → "I can't see your face";
  - face height > 60% of the frame → too close; < 13% → too far;
  - head touching the top edge → cut off; face centre below 64% → too low;
  - face centre outside 32–68% across → off to one side.
- **Wording follows the setup.** Handheld phone: "Move the phone to your left", "Hold the phone a bit further away". Laptop or tripod: "Move a little to your right", "Tilt the camera up a little".
- **No flicker:** a cue shows only after the issue lasts ~0.8 s and clears ~0.5 s after it's fixed. It sits just below the prompter line, away from the face area.
- **Toggle:** "Framing tips" in the record screen settings, on by default and remembered. `?sim=1&framing=1` runs the detector on the fake camera for testing.
- **Not yet tested with a real face.** The thresholds may need tuning after the first phone and laptop runs.

## 2026-11-29: Ticks from in-progress speech (user: "felt slow, ≥ 2 s")
**What the phone session showed.**
- Median tick came 2.0 s after the words, with AI-judged lines up to 6.5 s. AI calls took a median of 1.2 s.
- The main wait was Deepgram: while you talk continuously it sends **finished** text only every 3.7–5 s (interim text about every 1 s). Ticks waited for finished text.

**Change (user approved trading strict finals-only ticking for speed on screen):**
- **Provisional ticks.** Exact items (codes, names, links) and own-script points that clearly match the **interim** text tick on screen right away, using the same thresholds (digits must still match exactly).
- **AI check on interim text.** It runs on finished plus in-progress words when ≥ 4 new interim words arrive. A covered item whose quote is only in the in-progress words is shown provisionally.
- **Confirmation.** When the finished text arrives: local provisional ticks are re-derived; AI provisional ticks are confirmed if the quote is in the finished text, or dropped after two finished chunks without it.
- **Saved data unchanged.** Nothing provisional is ever saved: take log, proof page and coverage are finished-text-only, as before. The on-screen view, the prompter and auto-advance use confirmed plus provisional ticks.
- **Segment tracker fix.** After any forward move, the tracker holds that segment for ~20 spoken words, counting in-progress words. Before this, faster ticks made it briefly flap back (seen in the logs: s2 → s1 → s2).
- **Rate limit.** Live-judge limit raised from 40 to 120 calls/min per IP, because calls now also run on interim text.
- **Sim measurement:** 11 of 12 ticks appear as the words arrive (+0.0–0.7 s); AI-only lines about 2.5 s. Real phone timing will add Deepgram's ~1 s interim cadence.


## Pro-camera redesign + guided sample (28 Nov 2026)
User: "the UI is still very bad" and judges need "a very easily walkthroughable sample". Chosen with the user: guided replay, dark "pro camera app" look, animated creator now with a real clip later.
- **Theme.** One dark theme everywhere (replaces paper/typewriter). Geist + Geist Mono. Tick green `#3ee68b`, amber `#ffc53d` for brand time / unclear, REC red `#ff453a`, sky `#64b5ff` for "back to script". Done by remapping the zinc/emerald/amber/red/sky scales in `globals.css`, so every page follows. See DESIGN.md.
- **Shared overlay.** PrompterLine and SideRails moved to `components/hud.tsx`, used by the record screen and the sample. `inFrame` sizes them with container-query units inside a frame.
- **Prompter shows near misses.** When the current brand line is at "?", the prompter says what it heard: `Heard "code NIMBU 25". Say it again, exactly.` (real app too).
- **/sample.** A 90-second take replayed through the real CoverageEngine (`lib/replay.ts`): own-words ticks, brand name, link and the "NIMBU 25" near miss come from the real matcher, on in-progress and finished text. Scripted parts, stated on the page: the four meaning-only lines use recorded AI-judge answers (verbatim, applied through `applyJudge`), and segment moves follow the timeline, so it plays identically with no network. Eight chapters with one caption each, a "What OnCue did" log, the wrap card with a pickup, the proof, and "Open this take's full log" (a real project + takes built from the replay). Guarded by selftest.
- **Home** leads with the sample (it loops in the hero). "Try it with your voice" opens the demo script, then recording.
- **Bug fixed in passing:** `computeBrandSpan` counted the creator's own script points as brand lines, so in script mode the brand span covered the whole take. It now skips script pointers.
- **Real clip later.** The creator is an SVG illustration. To use real footage, keep the line texts in `LINES` (or write new ones for the clip), run the clip's audio through Deepgram for true word timings, and put the video behind the overlay. Real footage must be the user's own or properly licensed (e.g. CC BY with credit), never a creator's video used without permission.


## Real-creator sample (28 Nov 2026)
User: "take an actual video shot by an influencer … use that here as an example". Constraint I raised: a creator's video can't be used without permission (copyright, likeness, implied endorsement). Agreed route: a Creative Commons video.
- **Search:** YouTube with the Creative Commons filter; the licence was checked on each watch page ("Creative Commons Attribution license (reuse allowed)"). Indian creators found (Ishita Soni, Sarah Sarosh) speak Hinglish with Hindi-script captions only, so the user preferred English. A first English pick (The Tech Girl's iPhone review) was rejected by the user: "a lot of these videos … are edited. I want a normal video … just sitting and talking". OnCue is used while recording a raw take, so the sample must be one.
- **Screening for edits:** YouTube's storyboard sprites (preview frames every ~5 s) laid out side by side; rejected anything with B-roll, screen inserts or camera changes. Also rejected a single-take video on a sensitive personal topic.
- **Video:** "My First Talking Head Video (Why I Stopped Overthinking and Just Started)" by Tita edits (YouTube `7gZrE-HHYXw`, CC BY): one man in a chair talking to camera. First ~72 s (intro, why now, his message), which in the frames is one continuous shot with only a small burned-in "Introduction" title.
- **Played, not copied.** Embedded with YouTube's own IFrame player (youtube-nocookie.com), never downloaded or re-hosted, branding left visible. YouTube's captions are hidden (OnCue shows what it hears). Credit line with link and "not affiliated with or endorsed by the creator".
- **His script:** written by us as a creator's notes for that stretch (Intro / Why now / The message, 8 points), not his exact words. It includes one point he doesn't reach in the clip (asking viewers to comment), so the wrap has something real to flag. No brand: per the user, no real brand is presented as a sponsor.
- **Words and timing:** from the video's English transcript (line start times in seconds; words spread evenly in each line).
- **Recorded run:** `scripts/build-real-sample.ts` ran his words once through the real CoverageEngine, SegmentTracker and live judge (claude-haiku-5-5), with the record screen's rules: tracker on partials and finals, hints on semantic ticks, auto-advance, a judge call after each finished line. It saved the judge answers (at line end + measured latency) and segment moves to `lib/samples/real.events.json`. Result: Intro > Why now (0:30) > The message (0:46); 7 of 8 points; the comment ask missing; every quote verbatim (guarded by selftest).
- **Browser replay:** his words go through the real engine live (local and provisional ticks), and the recorded judge answers and segment moves are applied at their recorded times, synced to the video's clock. The feed no longer prints per-tick AI latency, because transcript-line-sized chunks make it unrepresentative of the live app.
- **/sample** has two samples: 1 a real creator (default), 2 a brand deal (the animated NimbuFresh take). The replay engine is generic (`SampleDef`).
- **Two real bugs found by the real clip, fixed for everyone:**
  - **Segment tracker false skip.** "I will answer… asking" jumped from Intro straight to the last part, because "will" and "ask" matched its notes. Fix: common filler words (will, would, have, going, about, …) are now stop-words, and skipping past a whole segment needs a score ≥ 0.75 (a real skip scores 2.5+; this false one scored ~0.45). Eval unchanged: 0 false ticks, real session 17/17.
  - **All-caps multi-word headings** ("WHY NOW") stayed in caps. They now become sentence case, with acronyms like CTA kept.


## Part-by-part shooting + proactive prompter (28 Nov 2026)
User: creators "don't talk through the full video. They have separate parts that they want to record individually… you will be assisting… the proactive AI teleprompter is going to help her go through that script." And the creator stays in charge ("he or she deciding how she wants to take the video forward"). Approved: "Yes, build it".
- **Plan (script page):** each part gets an editable opening line and target time; each point gets an editable 2–4 word prompter cue. `/api/prep` (Sonnet, one call before the shoot, never live) suggests them; "Go to the shoot" fills in only parts not prepared yet, and the creator's own edits are never overwritten (`cueEdited`). If the AI fails, cues fall back to the point's first words. The demo project ships with prepared cues (`DEMO_PREP`) so it needs no AI wait.
- **Shoot (record screen):** a shot list first: pick a part, or record the whole video in one take (the old flow, unchanged). In part mode: only that part's points (plus ruled-out lines) are judged; no segment tracker; the prompter under the lens shows the opening line before the take, then the next point as a big cue with the following one in grey, a time bar against the part's target, and "✓ part covered, stop when ready" with the next part's opener. Rails: the shot list (left) and this part's cues, done ones folding away (right). The live transcript is hidden by default (the creator doesn't need to read back what they said).
- **Verdict after each take:** all points said → kept automatically, "Next: <part> →"; otherwise the missing points (brand lines flagged as must-be-exact, with what was heard) and "Retake <part>" / "Keep this take anyway". `Take.partId` and `Take.keep` record it; the take log of a part take lists only that part's points.
- **One-take prompter** also uses the short cues now.
- **Samples rebuilt as part takes** (`lib/replay.ts` `SampleTake`, verdict holds between takes):
  - **Real creator:** "My First YouTube Video" by Michelle Manuel (YouTube `puvUnhwv7fc`, CC BY), a singer from Calcutta talking to camera in one continuous shot (checked with storyboard frames: uncut apart from title cards and two small photo inserts we don't use). Three uncut stretches = three part takes (Why I started / About me / What's on my channel). Her notes are ours; cues/openers come from the real prep AI; judge answers recorded per take (`scripts/build-real-sample.ts`). Result: 9 of 10 points, the "first London show" note genuinely missing → a real "own point, your call" verdict. The previous two picks were rejected by the user as edited.
  - **Brand deal (animated):** Story take ✓ → Brand take 1 says "NIMBU 25" → verdict: retake → Brand take 2 ✓ → shot list.
  - Viewers of the sample see "OnCue hears …" below the frame; it is never on the creator's screen.
  - An AI answer landing up to 4 s after stop counts for that take (the record screen's double-check after stop does the same).
- **Not done (open):** off-script nudges in part mode (the tracker isn't used there); choosing a different kept take from the take log; an editor-facing export of the shot list (takes per part).


## Before-you-start check, cleaner prompter, a sample judges can read (28 Nov 2026)
User: the on-screen UI was "very bad", nothing told judges that the overlay is what the creator sees or what she's saying, and the product should guide the creator *before* a session too: "positioning herself, lighting… a small before-start summary of what to talk". Approved: "Yes, build all three".
- **Prompter strip.** The part prompter is now one translucent strip across the top (part n/N, progress dots, time vs target, the big cue, the next cue small, a thin time line). The shot list shows only between takes; during a take, a small checklist in the bottom-right corner. Nothing sits over the face.
- **Before you start (record screen, on the device, nothing sent):**
  - *Framing:* the existing face detector + framing coach, plus an "eyes about here" guide line.
  - *Light:* `lib/shootcheck.ts` samples the frame at 64×36 and compares face vs background and left vs right half of the face: too dark (<60), washed out (>235), backlit (background brighter by >45), one side in shadow (halves differ by >40). A new verdict must hold ~1 s.
  - *Sound:* a Web Audio meter on the mic stream; the room floor (20th percentile dBFS) over ~4 s: dead mic (peak < −70), noisy (floor > −42). If the browser keeps audio asleep, "Tap to test the mic".
  - *Brief:* the part, its target time, the opening line, then its cues in order (or the whole video's parts for a one-take shoot).
  Thresholds are first guesses, unit-tested as rules, and not yet tuned on real rooms.
- **Sample, for judges:** a label "Michelle's screen while she records · what OnCue shows her under the camera lens"; numbered callouts (① her next point, ② what's left, ③ time on this part) during the first take plus a legend; a "What Michelle is saying" panel under the video where the words that ticked a point turn green with a "✓ cue" tag, from the engine's confirmed quote spans; the before-you-start check plays before the first take (an example reading, since a YouTube video's pixels can't be read; the brand-deal sample shows "sun behind you" being fixed).
- Real-sample answers re-recorded after the timeline shift: same outcome (9/10, the London point missing).


## Interactive walkthrough + "read this first" (28 Nov 2026)
User: "make the walkthrough interactive… before the walkthrough starts, tell the hackathon judge… please read through everything so that you understand the core problem statement."
- **Read this first** (`/sample`, before the player; remembered per tab session, "Read the brief again" in the nav): the problem (creators shoot part by part, forget points and brand lines, find out in the edit; teleprompters make you read), what OnCue does (plan, check, shoot, verdict), how to read the walkthrough (the frame is the creator's own screen, below is what they're saying, green = words that ticked a point, you drive), the two samples, and what's real.
- **The viewer drives:** the walkthrough stops at every step until Continue; the viewer clicks what the creator would: fix the light (sample 2), Start take, and the verdict's Next / Retake (verdicts wait for the click, `usePlayer({ interactive })`). Clicking a verdict button rolls straight into the next take without an extra stop.
- **Try it yourself:** at "Ticks in her own words" a "say it your way" box calls the real live judge (`/api/judge`) on the viewer's own wording of one of her notes; at "Strict where it matters" a code box runs the real exact matcher in the browser (NIMBU 25 → ?, "nimbu twenty" → ✓).
- The home page hero still plays the brand sample by itself (non-interactive, timed holds).
- YouTube captions: some viewers have them on by default; the player switches them off on load, on every state/API change and every second.


## UI pass with the ui-ux-pro-max skill (28 Nov 2026)
The user installed github.com/nextlevelbuilder/ui-ux-pro-max-skill. Its design-system search for a dark creator/camera tool returned "pure black + white contrast, cinematic, storytelling", which matches the current direction, so the look stays (its first, generic result was a light indigo "Soft UI" SaaS style, the kind of look the user rejected earlier). Used as a checklist instead, and fixed what it flagged:
- **Icons:** text glyphs (▶ ❚❚ ↺ ● › ×) on controls replaced with a small SVG set (`components/Icons.tsx`); the said-tick is an SVG check.
- **Cursor and feedback:** Tailwind 4 no longer sets `cursor: pointer` on buttons, so every button, tab, link, label and select gets it, plus 180 ms colour/shadow transitions.
- **Contrast:** muted text (`zinc-500`) raised from #74747c to #8d8d96 (≥ 4.5:1 on page and cards); `zinc-600` is now only for placeholders and decoration.
- **Sizes:** readable text is at least 12px; main controls are at least 44px tall (sample tabs, header buttons, step bar, record-screen setup chips, remove-point buttons).
- **Motion:** the "click this next" pulse is a CSS class that respects reduced motion (it was an inline style that didn't).
- Checked in the browser: 14/14 visible buttons on /sample show the pointer, none are under 40px, and there's no sideways scroll at 375px.


## Neubrutalist restyle, the chai demo, and the judge's own shoot (28 Nov 2026)
User: "homepage is shit. so is the color pallete… make the overall ui/ux better and more quirkier" (with the ui-ux-pro-max skill), then "the [Nimbu] script is shit… we need an interactive session where the judge only records a video, and in the end we show him how the video went and how the AI helped… a little bit funny… that can hook the judge."
- **Direction (user's pick from the skill's options): neubrutalist studio.** Cream paper #fff6e5, ink #111, thick black outlines, hard offset shadows, sticker badges, pop colours (pink #ff4f8b CTA, yellow #ffd23f highlighter/brand, blue #3a86ff info, mint #2ec4b6 ticks, red #ff3b30 REC). Type: Lexend Mega display + Public Sans (the skill's "Neubrutalist Bold" pairing), Geist Mono for timecodes. Done as a token remap (paper vs `.stage` camera scope) plus `.nb-card / .nb-btn / .sticker` in Tailwind's components layer so colour utilities still win. The record screen and the sample frame stay dark (`.stage`) with the same pop colours; the nb shadow there is pink.
- **Home rebuilt:** loud headline with a highlighter, the live sample in a tilted chunky "monitor" with stickers, a scrolling ticker band (reduced-motion safe), the reshoot problem as three colour cards, four steps, a black CTA block.
- **New demo: "The office chai machine: a review", sponsored by ChaiGPT** (made up: "an AI that answers every question with a chai recipe"). `lib/chai.ts`: script, brief, items (ChaiGPT, the recipe claim, CHAI42, link, disclosure; ruled out: "cures Mondays", "better than coffee", "guaranteed"), prepared cues and openers. Checked on the real matcher: "CHAI 24" → ?, "CHAI 42"/"chai forty two" → ✓, the spoken link ✓, "cures Mondays" flagged. The NimbuFresh demo stays in `lib/demo.ts` only because the eval's recordings and expectations use it.
- **Sample 2 rebuilt on the chai script** (`lib/samples/brand.ts`): review take → sponsor take says "CHAI 24" → retake. The animated creator now sits in an office with a window behind her (why the light check fires) and the chai machine steaming on the counter.
- **The judge's own shoot:** `/try` (the funny brief, their plan as cue cards, a dare to fumble the code once) → the record screen opens straight on part 1 (`?part=`) → part takes with verdicts → after the last part, **"See how your shoot went"** → `/p/[id]/report`: points said in their own words, brand lines exact, slips caught before they packed up, typical time to a tick; "How the AI helped you" (cues/openers written beforehand, live ticks on device vs AI with quotes, each slip and how it was fixed, overruns); each part's kept take with its video, timestamps and their exact words. "Try it with your voice" everywhere now goes to `/try`.
- **Ops issue found while testing:** the Anthropic account ran out of credit ("Your credit balance is too low"), so every AI call fails, on the live site too. The record screen now says so when it happens ("The AI check is offline… codes, links, names and close matches still tick"). Needs a top-up by the account owner.
- **Display font changed to Bricolage Grotesque (29 Nov 2026).** User: "the letter spacing is so weird". Lexend Mega (the skill's neubrutalist pick) is an extra-wide face with very loose built-in spacing; headings broke into short stacked lines and read badly. Bricolage Grotesque keeps the chunky, quirky feel with normal spacing (weight 800, -0.02em). Hero headline re-sized for it (one line per sentence from 375 px to wide desktop).

## Editor markers: footage frame rate (29 Nov 2026, review finding F1 on PR #7)
The Resolve EDL and Premiere XML markers were always timed at 30 fps non-drop-frame. Phone video is often 29.97, so a marker at 10 min would land about 18 frames (0.6 s) late, and 24/25/60 fps footage would drift more.
- **Picker:** the marker download now has a frame-rate select (24 / 25 / 29.97 / 30 / 60, default 30). It isn't remembered between visits; the default stays 30 so the golden files don't change.
- **29.97 = NTSC drop-frame.** Frames run at 30000/1001 a second. Timecode is SMPTE drop-frame: labels ;00 and ;01 are skipped at each minute except every tenth (1 h = 107,892 frames). The EDL says `FCM: DROP FRAME` and uses `;` before the frames (`01:00:59;28`); the Resolve timeline start is read as 01:00:00;00. The xmeml uses `<timebase>30</timebase><ntsc>TRUE</ntsc>` and a `DF` timecode display, per the FCP7 XML format (timebase is the whole-number rate, ntsc marks the 1000/1001 rates). Marker `<in>/<out>` are real frame counts.
- **24 and 60 are true 24/60**, not 23.976/59.94 (the code would handle those, with no drop-frame for 23.976, but the picker doesn't offer them).
- **Not verified:** no real import into Resolve or Premiere was possible here; the strings are unit-tested against hand-worked SMPTE values (`lib/editorExport.test.ts`). Variable-frame-rate phone video still drifts a little whatever is picked.

## Review fixes and team product calls (29 Nov 2026)
Teammate Divyansh (GitHub DB00708) had four read-only reviews done of `main` at 389db4d: accuracy, latency, cost and all issues. They found 26 issues plus the accuracy, latency and cost findings. The fixes land as four PRs into `neubrutal`. Each PR owns a separate set of files, so they don't conflict:
- **PR A #2:** spend caps and API hardening (cost F1–F11, L4, L7, L9).
- **PR B:** matcher accuracy and eval (accuracy S1–S3, M1, L5, L6, M9).
- **PR C:** recording reliability and latency (H3, latency 1–9, M3, M7, L1, L10–L12).
- **PR D #1:** data, privacy and docs (H1, H2, M3 copy, M5, M6, M8, L2, L3, L8, L13, L14).

Divyansh asked us to make the product calls instead of leaving them as questions, so Harsha only has to review. Each call, and why:
- **H2, transcript sync:** sync stays on by default, because share pages and `scripts/recent-takes.ts` need it. The privacy copy now says what leaves the device. Each project has a "Keep this project on this device only" switch on the Checklist page.
- **M7, ticks from interim text:** provisional ticks get an outline "hearing" style, and the prompter moves on only after confirmed ticks. A solid ✓ that can disappear breaks "never falsely say done". The fast feel stays.
- **M4, judges sharing one venue IP:** per-IP limits raised (llm 60/min, stt 120/h, final 6/min in its own bucket). The daily budget is the real spend cap now.
- **M5, anyone with a project id could overwrite it:** a per-browser write key, enforced once the migration runs. The app works before and after.
- **M6, forgeable proof page:** it's labelled "Self-reported by the creator" now. Server-signed proof is parked (see `docs/NEXT_FEATURES.md`).
- **M2, language:** a language picker gets built (feature N1) instead of asking. Tamil browsers still default to Tanglish, so the demo doesn't change.

**Left for Harsha:** run `npm run db:migrate` once after merging. It applies `0002_daily_spend.sql` (the global budget counter) and `0003_write_key.sql` (the write key). Both are idempotent, and both features fail open without them. Also set provider spend caps in the Anthropic, Deepgram, Vercel and Supabase dashboards (`docs/HACKATHON.md`).

**What's next:** seven features in three PRs (E, F, G), built on top of the fix PRs. What and why: `docs/NEXT_FEATURES.md`.


## Spend caps and API hardening (29 Nov 2026, PR A #2)
Paid routes validate their bodies with zod and cap each free-text field: oversized → 413, malformed → 400. Display text is clipped rather than rejected, so a live take never fails on a long heading.
- `max_tokens`: brief 3000, plan 2000, final `min(3000, 1000 + 50 × items)`.
- `final` has its own 6/min/IP bucket. `llm` is 60/min and `stt` 120/h per IP (M4).
- **Daily budget** (`lib/budget.ts`, `DAILY_BUDGET_USD`, default $25): counts estimated $ per LLM call and per STT mint, and returns "Demo is busy" when it's over. It's per-instance, plus a global Supabase counter (`0002_daily_spend.sql`) that fails open until the migration runs.
- Each LLM call logs one JSON line: route, model, tokens including cache, IP hash, ms, estimated $.
- The judge's system prompt is a cache breakpoint. Measured in the eval run: 77 of 78 judge calls hit the cache (prefix ≈ 1,149 tokens; Haiku 5.5's minimum is 512).
- The final pass skips items already said live, but still asks for the brand segment.
- `req.signal` cancels the provider call when the browser aborts. Server timeouts: judge 3.5 s, final 6 s, no SDK retries.
- Deepgram's temp-key fallback is off unless `DEEPGRAM_KEY_FALLBACK=1` (the bearer grant is verified, 28 Nov).
- VoiceInput stops after 2 minutes. The SEBI helper item is semantic.


## Data, privacy and docs fixes (29 Nov 2026, PR D #1)
- **Delete take deletes the server copies too.** `DELETE /api/takes/[id]` removes the take, its pickups, the reports made from it and their snippet files. Reports now store `takeId`; older ones are matched on take number + duration. A sync also purges server takes missing from the client snapshot, because the device holds the primary copy.
- **Safer sync:** child rows use stable ids (a UUID-v5 layout over sha1 of project id, kind and item id). They're upserted, then the project's other rows are deleted. There's no transaction or RPC, because that would need a migration. The client runs one sync at a time.
- `/api/share` saves only the projects row (needed for the foreign key), never the part-filtered project.
- Snippets must be RIFF/WAVE PCM with only fmt and data chunks, ≤ 5.5 s.
- **Share page cache:** the share page reads the DB through `unstable_cache`, tagged `share:<slug>`, with `revalidateTag` on delete. This follows the Next 16 docs; Cache Components stay off.
- **Sync stays on by default.** The "Keep this project on this device only" switch stops sync and deletes the synced copy. Proof pages already shared stay live. The privacy copy says the brief and transcripts are saved on the server and checked by Anthropic.
- **Per-browser write key:** sent as `x-oncue-write-key`, stored as a SHA-256 in `projects.write_key_hash` (`0003_write_key.sql`). The first writer claims the project; others get a 403. It's enforced only when the column exists.
- The proof page is labelled "Self-reported by the creator".

## Matcher accuracy fixes (29 Nov 2026, PR B #5)

A ✓ now needs more than the right characters. Fixes accuracy review items S1-1 to S3-5.

1. Bullets under BRAND are strict brand lines (`fromScript: false`). They never get a local word-overlap ✓.
2. Your own points refuse a local ✓ when a negator (not, no, never, illa, nahi, without, zero…) is in or just before the matched words.
3. A line that names a code, link or price stays ? until that item is ✓.
4. A word + number code needs a cue word (code, coupon, promo, use, apply; Tamil kodu, yoos) within ±4 tokens. The exception: the ASR wrote it as one word or spelled it. Otherwise ?.
5. Link domain and path parts must match exactly.
6. Digits split by a pause are ?.
7. Every judge and final-pass ✓/⚠ goes through `isEvidence`: word-bounded verbatim; ≥2 content words for brand lines (1 for own points and forbidden phrases); overlap with the item; no negator before it (or a Tamil/Hindi negator right after).
8. The final pass can move a deterministic ⚠ to ?, never to ✗.
9. Ambiguous number words (ek, tera, saath, onnu, das…) count only next to a same-language number. No cross-language merges. "paathu" is not 10.
10. Bare prices need a price word.
11. No global confusion table. Brand rows live in the brand's project.
12. Prompt text is escaped and marked as data.

The eval gained 16 near-miss and negative clips. Semantic false ✓ and forbidden false ⚠ are hard targets. Every number from the eval is simulated ASR, not real audio.

**Taken by us, open to Harsha's veto:** strict BRAND bullets; the code cue trade-off (a few true codes become ? instead of ✓); seeding `DEMO_CONFUSIONS` in the demo projects; showing negated forbidden phrases live; dropping das/saath as bare numbers. **Still open:** S2-5, S2-3, M9.

**Cross-PR follow-ups (land in the combined branch):** `services.ts` uses `own: i.fromScript ?? /^s\d+-/.test(i.id)` (not `!!i.fromScript ||`), so an explicit `fromScript: false` stays strict; `local.ts` seeds `confusions: DEMO_CONFUSIONS.map((c) => ({ ...c }))` in `newDemoProject` and `newDemoScriptProject`.

## Recording reliability and latency (29 Nov 2026, PR C #3)

- **STT pre-connects on the setup screen:** token plus Deepgram socket, KeepAlive every 3.5 s, re-opened every 50 s or when the tab becomes visible if it died.
- **Record starts at once:** the PCM worklet starts and queues up to 60 s of audio until the socket opens. Each socket's times are offset by its first chunk index.
- **Fallbacks:** token or socket failure → Web Speech. An abnormal close → one re-mint and reconnect, then Web Speech.
- **Keyterms** = every spoken exact item in the project (all parts).
- **Final pass** starts when STT stops, in parallel with the media save. The take is saved at Stop and patched afterwards. Client cap 10 s. If the final pass fails, a brand ✓ from `live_judge` or `script_match` becomes ? "Heard live, but the full-take check didn't finish" (we chose ? over an "unconfirmed" badge: never falsely say done).
- **Provisional ✓** is drawn as a dashed "hearing ✓". The prompter auto-advances only on confirmed ticks (M7).
- Client judge abort: 4 s.
- **MediaPipe** (Apache-2.0) loads after the STT pre-connect and runs at 1 Hz while live. The wasm binaries (~15 MB) are not committed: a pre-build script copies them from `node_modules/@mediapipe/tasks-vision/wasm`. Only the small BlazeFace model is committed. The CDN stays as fallback.
- **Warm-up:** OPTIONS requests to `/api/stt-token`, `/api/judge` and `/api/final` on mount.
- **Storage:** warn under 100 MB free. A failed media save sets `hasVideo`/`hasAudio` to false and shows a message.
- **Low-power devices (L10):** keep the video, drop live ticks.

## 29 Nov 2026: PR E, works for any creator (N1–N3) (#9)
- **Language packs (N1).** A project has one language: English, Tanglish (default) or Hinglish (`lib/match/lang.ts`). It sets the Deepgram hints (`en`, `ta-en` → `language=multi&language_hint=ta&language_hint=en`, `hi-en` → `language_hint=hi&language_hint=en`; the hi/en hints were verified to return 101 on 28 Nov) and loads only that language's number words, negators, code/price cue words and currency words. English is in every pack; Tamil and Hindi never load together. No language = Tanglish, so old projects and demos are unchanged (no-LLM eval output for clips 01–26 byte-identical, measured).
- New projects default from the browser: Tamil → Tanglish, Hindi → Hinglish, else Tanglish. Stored on the device only (no DB column yet).
- Brief extraction: the language goes in the user message (system prompt and cache unchanged); spoken forms are digit-checked in the project's pack.
- **Listening-for (N2).** The checklist shows the forms the matcher uses in this language and the ones it can't. An added form must say the line's digits exactly in that language; code/link forms must keep their letters; names can't gain a number.
- **I said it (N3).** On a ? brand/product line from the word matcher, the creator can confirm "heard: X → Y". It adds a `taught` row to the project's confusions (and its canonical to the keyterms). The take already shot never changes. Never for codes, prices, links, meaning lines, or any heard number.
- Eval: 10 Hinglish clips (27–36, GlowLab, simulated ASR). Known gap, not fixed here: the word matcher's forbidden check ignores negators (clip 36 is LLM-only).

## 29 Nov 2026: PR F (N4 kept take + editor markers, N5 part-mode nudge) (#7)
- Keep this take: the take log sets `keep` on one main take per part (lib/takes.ts keepTake). Same field the record screen writes; it syncs with the take.
- Editor markers per part, timed on the kept take (latest take when none is kept): Resolve marker EDL (`|C:ResolveColorX |M:name — note |D:frames`, start 01:00:00:00) and Premiere FCP7 XML (xmeml v4 sequence markers, point markers out=-1). 30 fps non-drop. Built in lib/editorExport.ts, golden-tested in lib/editorExport.test.ts.
- Verified: Resolve's import path (Timelines → Import → Timeline Markers from EDL) and the marker line shape, from third-party examples (chapterize README, solace gist), not from Blackmagic's manual (PDF too large to fetch). Premiere sequence-marker import from FCP XML: Adobe staff answer, Oct 2024. Not yet tested by importing into either app.
- Markers never upgrade a status: ? stays CHECK, lines with no time (missing, or pickup only) go into the PART marker's note.
- Part-mode off-script nudge: 15 s without a new ✓ in the part (and points left) → amber strip "Back to: <next point>". Whole-video mode keeps 20 s. Both use lib/offscript.ts.

## 29 Nov 2026: PR G, measure it (N6 /ops, N7 real-audio clips) (#8)
- **Tokens per take ride in `take.timing`** (`judgeUsage`, `finalUsage`, `finalMs`, final-pass ticks). `/api/judge` and `/api/final` return the `logCall` tally as `usage`, and the record page sums it. Why: production only logged tokens to stdout, and a new table needs a migration. Client-reported, so bad values are dropped. The `daily_spend` counter stays the server-side truth.
- **`/ops?key=<OPS_SECRET>`.** Constant-time check, at least 16 characters, 404 on a missing or wrong key. Numbers only, takes numbered 1..N. It selects `started_at, coverage->timing` and never the transcript. Newest 500 takes, `unstable_cache` for 60 s. Ticks: local = exact/script_match/pickup/provisional, AI = live_judge, final = final_pass. Taps are left out.
- **Final-pass words→✓** = take end + final round trip − end of the words.
- **Real-audio clips:** `?capture=1` in `next dev` saves the live 16 kHz PCM as WAV plus a label JSON (consent, speaker alias, human label per line, no transcript) under `fixtures/audio/`. This is gitignored except `consented/`, which a person moves files into by hand. Compiled out of production builds, and `/api/dev/capture` 404s there.
- **`npm run eval`** reports real audio (captured takes and SPEC §10 recordings) in its own section, through Deepgram nova-3 pre-recorded (`language=multi`, no `language_hint` because it isn't verified for pre-recorded). A false ✓ or false ⚠ on real audio fails the eval; recall is reported only. The simulated section no longer swaps in audio.

## Feature PRs: merge order (29 Nov 2026)

E (#9), F (#7) and G (#8) were built in parallel, each on top of #6. Each one passes its checks alone. Together they conflict in a few shared files: `scripts/selftest.ts` (each appends checks), `app/p/[project]/takes/[take]/page.tsx` (E and F) and `app/p/[project]/record/page.tsx` (small hunks in all three). Merge them in the order E, F, G, and rebase each later PR after the one before it merges. The conflicts are appends, so they're kept side by side.

## 30 Nov 2026: review fixes merged with #6 (owner: "merge those instead of holding 3 and 6… you make the fixes and merge")
- **Stop saves the cautious take first.** The take saved at Stop has placement and `markUnconfirmed` applied, as if the full-take check failed; the check's result upgrades it. Why: a tab closed or killed in the ~10 s before the check lands left a live-only brand ✓ saved for good (CLAUDE.md: never falsely say done). The screen still shows the live states with "Double-checking…", and the leave-page warning stays on until the check lands.
- **`markUnconfirmed` uses `fromScript ??`,** the same rule as `services.ts`: a BRAND bullet parsed from the script keeps no live-only ✓ when the check fails.
- **No STT left open after Stop:** a Deepgram socket that opens or reconnects after `stop()` is closed; a delegate that finishes starting after stop is stopped; the pre-connect is disposed if mic capture fails.
- **Idle pre-connect closes after 2 minutes untouched** (any tap or key re-opens it). Verified on 30 Nov in Deepgram's docs: a socket with no audio or KeepAlive closes after 10 s (docs/audio-keep-alive), and pay-as-you-go streaming is up to 150 concurrent requests per project (reference/api-rate-limits). The docs don't say whether idle KeepAlive time is billed, so an abandoned setup tab shouldn't hold a stream.
- **A judge quote that fails only a negation rule shows ?, not ✗,** with the quote and "there's a 'not' or 'no' near it. Check it." Idioms like "don't forget to check the link", "not gonna lie", "no joke", "bhoolna nahi" were silently dropped, so good lines stayed ✗. `isEvidence` is unchanged, so nothing new reaches ✓; a ✓ already earned is never lowered; forbidden items keep the strict rule.
- Left as follow-ups (posted on the PRs): `DAILY_CALL_CAP` gating the free webspeech path, judge per-IP limit for venue Wi-Fi, SEBI helper digits, bare Hindi/Tamil number words in codes, write-key claim race.

## 30 Nov 2026: feature PRs E (#9), F (#7), G (#8) merged after review fixes (owner: "You fix them")
Each was merged with `neubrutal` (no force-push), fixed, checked, then squash-merged in the order E, F, G. Review notes and fix commits are on each PR.
- **E #9: negators are shared by every language pack.** Only number words, code/price cues and currency words are per pack. A negator can only make a ✓ harder, and a Hindi speaker who never opens the picker gets the Tanglish pack, where "paraben free nahi hai" had given a local ✓.
- **E #9:** the Hinglish "so sau" guard is Hinglish-only. In every pack it had also caught Tamil "oru", so "oru aayiram rooba" (₹1000) stopped being a number.
- **E #9:** `taught` survives the server schema. Added name forms must sound like the name (ratio ≥ 0.6).
- **E #9:** for an "X-free" claim, a negator stating the absence counts as one evidence word ("no gluten" for gluten-free). It used to pass only because "at" was misread as Hindi 8.
- **E #9, kept as is:** the Web Speech fallback stays `en-IN` for Hinglish, as for Tanglish (romanised output the matcher reads).
- **F #7:** the auto-keep at Stop decides on the stored project, so a part never gets two kept takes. EDL markers on one frame move on by one frame. A ruled-out line said only in a pickup is listed on the PART marker. The part-mode nudge counts provisional ✓. Not tested by importing into Resolve or Premiere.
- **G #8: `/api/dev/capture` answers only a localhost Host and Origin,** because `next dev` behind a Cloudflare quick tunnel isn't production. It also checks size before parsing, accepts only 16 kHz mono 16-bit PCM, never overwrites (`wx`) and caps the folder at 400 files.
- **G #8:** `/ops` orders by `created_at`, drops out-of-range client numbers and sends `no-referrer`.
- **G #8:** the real-audio eval fails on a ✓ on an unlabelled line of a captured clip. The capture panel needs every spoken line labelled.
- **Checks on the final tree:** exact 69/69, semantic 43/44, real 16/17, false ✓ 0, false ⚠ 0, build passes. The two differences are borderline AI calls that err cautious.
- **Owner actions before the next deploy:**
  - `npm run db:migrate` (0002, 0003);
  - set `OPS_SECRET` (≥ 16 chars), `LOG_IP_SALT`, and provider spend caps;
  - rotate `OPS_SECRET` after the demo.

## 30 Nov 2026: /try is now a long-form video, with points instead of lines (owner's call)
User: "The try it yourself thing is very bad, like the script, the take part, and everything… this is aimed for creators who do long form content." Then the owner picked these options:
- **Topic:** "5 money mistakes I made in my 20s", a ~11-minute talking-head video in 7 parts, sponsored by **Paisaurus**, a made-up savings app (`lib/money.ts`).
- **Shoot size:** the judge shoots 2 parts, one story part and the sponsor part (~3 min). The other five come already shot.
- **Cues:** short points only (a few words each). Only the brand's must-says are shown exactly.

How it works:
- **The five other parts are pre-shot.** They are sample takes written for the demo: `preShot: true`, no recording, quotes verbatim, final-checked, and labelled as such on /try, in the shot list and in the report.
- **One pre-shot part shows a catch.** Mistake 1's first take forgot "six months aside"; the kept retake has it.
- **Pre-shot lengths are realistic.** Each pre-shot take is about as long as its part's target, with its lines spread across it. The report shows "excerpt of what was said".
- **The report counts only what the judge shot** in its stats, and lists all 7 parts.
- **Wording fixes in the report:**
  - pre-shot quotes read "said", not "you said";
  - a ? on a talking point no longer claims "the digits didn't match" (that wording is kept for codes and prices).
- **The dare** is to say "PAISA 15" on the first sponsor take; the verdict shows ? with what was heard.
- **No openers** for this demo: the judge starts each part however they like.
- **Sim mode** (`?sim=1`) plays matching takes for parts 3 and 4.
- **The chai demo stays** for the /sample walkthrough and the eval.

## 30 Nov 2026: the live link is now https://oncue-app.vercel.app
User: "Why is OnCue still hosted on sutradhar-record.vercel.app… it should be on OnCue." `oncue.vercel.app` and `getoncue.vercel.app` belong to someone else, so `oncue-app.vercel.app` was added as a production domain of the same Vercel project. Every production deploy updates it. `sutradhar-record.vercel.app` keeps working, so links already shared don't break (the form needs the live link to work until 2 Dec). README, DEMO_SCRIPT, HANDOFF and /pitch (whose exact brand line is the live link) now use the new name.

## 30 Nov 2026: hackathon track confirmed: Small business
Owner: "in the Wispr Flow hackathon it should come under the small businesses category." OnCue's framing for the track: every creator is a small business, with brand deals as revenue and reshoots as cost. The pitch deck's cover and users slide say so.

## 30 Nov 2026: points tick in context and in any order; the prompter shows the topic to cover next
Owner, after a test shoot of the demo video: "I was contextually talking about the next point, but it was not actually ticking it… the order also shouldn't matter… it should tell me what topic I should cover next."

What was wrong:
- **Paraphrases were dropped silently.** A live AI tick needed its quote to share a word (or stem) with the point's text. A point made in context ("that thing I planned just slips away" for "you forget a point") failed that check, even when the AI was sure.
- **The AI only judged the newest sentence,** with the last 20 s as background, so a point built over several sentences was often missed.
- **The prompter always showed the next point in plan order,** so covering point 3 before point 2 left the cue pointing at the wrong thing.
- **Cues read like lines to say** ("Every tick is live"), not topics to cover.

What changed:
- **Own points can be made in context.** For the creator's OWN talking points only, a "high" AI call no longer needs a shared word (`evidenceCheck(..., loose)`). The quote must still be verbatim, at least 3 content words, and not negated. A "medium" AI call, a 2-word quote, or any negator near it still never ticks.
- **Brand lines are unchanged and stay strict:** they still need their own words, and codes and links still match exactly on the device. This keeps the "never falsely say done" rule where it matters, for what a sponsor paid for.
- **The AI reads the context and the new speech together** (last ~45 s instead of ~20 s), and is told that points come in any order and are often made across sentences or by referring back.
- **The AI picks the topic to cover next** (`nextItemId` in the judge answer): the open point the creator's latest speech leads into. The prompter shows it under "cover next", with the other open topics as "also left"; the corner checklist puts it on top with an arrow. Before the first check, or when the pick is already ✓, plan order is the fallback.
- **Cues are topic labels.** The prep prompt now asks for a 1–4 word topic ("Indian languages"), never words to say. The /pitch and /try demo cues were rewritten the same way.
- **Laptops and desktops get 1080p by default** (no touch screen → ideal 1920×1080); phones and tablets stay at 720p. 1080p takes are saved at 4 Mbps instead of 1.5.

## 30 Nov 2026: topics judged by topic, a steady "cover next", spoken "hyphen"; the demo's close drops privacy for an honest MVP line
From the owner's demo shoot (project db3c50dc, 7 takes):
- **"Indian languages" never ticked live.** Said: "works in all Indian languages, Hindi, Tamil". The AI judged it against the plan's wording ("English, Tanglish and Hinglish") with the every-part rule, so it stayed open until the final pass.
- **"Points, not scripts" only ticked when the cue was read out.** The explanation ("not gonna give you the entire script… small points") was missed.
- **The link was missed entirely:** "on queue hyphen app dot vercel.app".
- **The topics reshuffled a lot**, because each AI check (every 1–2 s) could pick a different next topic, and the chips re-sorted as topics were covered.

Changes:
- **Own points are judged as topics.** The AI gets the topic label with the plan's wording, and is told a YOUR SCRIPT topic is covered once the creator clearly talked about it and made its main idea: the plan's details, examples or lists aren't required. The every-part rule now applies to BRAND items only (live and final pass). Replayed on the owner's real lines, both now tick live; a line that only mentions English in passing still doesn't.
- **A steady "cover next".** A new pick replaces the shown topic only if two checks in a row agree; "no pick" or a stray pick keeps it. The AI is told to follow the plan order unless the speech has clearly moved into another topic. The chips stay in plan order and only tick; they never move.
- **"hyphen" is spoken "-"** (`SYM_EN`: hyphen/haifan → dash), and /pitch's link also accepts "on queue dash app dot vercel dot app". The planned "apps" slip still shows "?".
- **The demo's close** (owner): the privacy point is dropped ("it's not a real product yet") and two honest points are added: "This is an MVP built in two days, so it can make mistakes" and "With more time, it becomes a proper product".
- **Eval note:** the first eval run after this change passed every false-tick target (0 false ✓) but failed one forbidden check: clip 24, "ChaiGPT is **not** better than coffee", came back ⚠ once. That path is untouched by this change (it passed in the run before), and a direct repro on the live judge and final pass got it right 3 out of 3 ("negates the forbidden claim"). Treated as one-off model noise; deployed, with a full eval rerun afterwards.
- **Follow-up:** the eval rerun failed clip 24 again, so it wasn't noise. With the live state "forbidden" (the exact layer heard "better than coffee"), the final pass read "not better than coffee" as "any comparison with coffee brands" 2 times out of 3. The final-pass prompt now says a denial is never "forbidden": it is "maybe" with the quote and a reason, so a person checks it (the app shows ?). Repro 5/5 correct; full eval PASSED: 0 false ✓, 0 false ⚠, semantic 43/44 (the miss is a cautious ? on clip 03), real sessions 16/17.

## 2 Dec 2026: from the demo-shoot logs: a "not … script" bug, talking points as keyterms, Sonnet 5.5 as the live judge
Read all 50 real takes of the demo-video projects (30 Nov, 31 min of speech, `scripts/recent-takes.ts 72`). Instant ticks were fine (87 at p50 0.7 s), links and brand names ticked in 0.7 s, and there was no false ⚠. Four problems:
- **"Points, not scripts" came back ? on clear paraphrases** (4 takes, both final runs): "point by point thing, not an entire script". The item's own wording has a "not", so `evidenceCheck` requires the quote to restate the absence, and `statesAbsence` only looked at the first content word after the negator ("entire", not "script"). **Fix:** for the creator's own points only (`loose`), the negated thing may come up to 8 words later in the same clause (`LOOSE_NEG_REACH`). Brand lines keep the strict rule ("no added sugar" must be restated right there). Selftests cover both, plus "it doesn't give you points, it gives you a full script" never ticking.
- **Deepgram misheard the topic words:** "live ticks" as "live text / live tech / tics / live taking" (6×), "MVP" as "MPP" (2×). "Live ticks" ended at ? in part 1 of both 3-minute runs. **Fix:** the creator's own topic labels are now sent as keyterms too, after the brand terms (which keep priority under the 40-term cap). Deepgram docs (developers.deepgram.com/docs/keyterm, read 2 Dec): Nova-3 keyterms work for monolingual and multilingual, multi-word phrases are allowed as one keyterm, the limit is 500 tokens a request, 20–50 terms are advised, common words should be avoided. A 5-part project sends ~17 terms.
- **Ticks that only the AI could give were slow:** 35 of them, p50 3.8 s, p90 10.9 s, worst 26 s; in the 8½-minute video five took 5–11 s. **Fix: the live judge is now Claude Sonnet 5.5 with thinking off** (`thinking: {type: "between_tools"}`, since Sonnet 5.5 rejects `disabled`; effort low). Bench on 11 real moments from the shoot (`scripts/judge-model-bench.ts`, fixtures in `scripts/fixtures/demo-judge-cases.json`, 3 runs each): Haiku 5.5 (thinking off) 23/33 right, p50 1.65 s; **Sonnet 5.5 (thinking off) 31/33, p50 1.33 s, p90 1.98 s**; Sonnet 5.5 with low thinking 27/33; Opus 5.5 (low effort; thinking can't be turned off) 31/33, p50 1.37 s at twice Sonnet's price. Sonnet fixed "Indian languages" and both "where it goes next" cases that Haiku missed every time, and never ticked the wrong-reason case ("you can fumble a point midway" for "Fumble a paid line"), so no prompt change was needed for that one.
- **Every live check is now logged with the take** (`timing.judgeLog`: take time of the last word seen, ms, ids called high / medium; capped at 400), so the next slow tick can be explained from data instead of guessed.
- **Cost:** Sonnet is 20× Haiku per token. From the shoot's real usage, live judging goes from ≈ $0.005 to ≈ $0.09 a minute of recording. The daily cap (`DAILY_BUDGET_USD`, default $25) now covers ≈ 4–5 hours of recording a day across all users; raise it in Vercel if the finale needs more.
- **Checks:** selftest all passed; full eval PASSED with the same results as before the change: 0 false ✓, 0 false ⚠, exact 69/69, semantic 43/44 (a cautious ? on clip 03), real sessions 16/17; judge p50 1.45 s, p90 1.97 s.
