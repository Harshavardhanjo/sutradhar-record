# Sutradhar Record: Foundation (read this first)

> **Language: English + Tanglish** (changed 28 Nov 2026, see `docs/DECISIONS.md`, "Language switch to English + Tanglish"). Where this doc says Hinglish or Hindi, read Tanglish: the code, prompts and STT hint target Tamil-English, always shown in Latin script. Hindi number words remain in the normaliser.

> **For Claude Code:** this project is **separate** from Sutradhar Director (the AI assistant director project). They live in separate repos with separate deployments and separate databases, and share no code. Read this file, then `docs/SPEC.md`.

---

## 1. Context

- **Event:** "India Runs on Voice" hackathon (Scaler x Wispr Flow).
- **Deadlines:** submission closes **30 Nov 2026**. Organisers test the **live link**, which must stay public and working until **2 Dec 2026**. One submission. Shortlist 2 Dec; finale 13 Dec, Bengaluru.
- **What judges care about:**
  - voice that is essential, not decorative;
  - output nobody has to edit;
  - works in noisy Hinglish on a cheap (~₹10k) Android phone;
  - habit;
  - a clear payer;
  - real users with real quotes.

## 2. Product thesis (keep every decision consistent with this)

**Sutradhar Record knows what you were paid to say.**

1. A creator pastes or speaks a brand brief.
2. It extracts every must-say line, plus the lines that must never be said.
3. While the creator records naturally, it listens and ticks each line off as it's said in their own words.
4. Before they stop, it warns them about anything they missed.
5. They then get a take log for the editor and a proof-of-delivery page for the brand.

**Two rules that override everything:**

1. **Verbatim evidence only.** Required lines are stored verbatim from the brief. Every "said it" tick carries an evidence quote that is an exact substring of the transcript, checked server-side.
2. **Never falsely say "done".** A line is ✓ only when evidence is strong. Digits in codes and prices must match exactly. Uncertain stays **?** and is shown as such. A false tick destroys trust, while a false "missing" costs the creator only a few seconds.

## 3. Users and payers

- **Primary:** YouTubers and creators doing brand deals. Payer: the creator. Price assumption to test: ₹299–499 a month.
- **Secondary (roadmap):** talent agencies and MCNs managing many creators, who would buy compliance proof per campaign.
- They speak **Hinglish** and Hindi. UI copy is English with Hinglish-friendly microcopy.

## 4. Tech stack (defaults; change only with a logged reason in `docs/DECISIONS.md`)

| Layer | Default | Notes |
|---|---|---|
| App | **Next.js (App Router) + TypeScript + Tailwind**, mobile-first PWA | |
| Hosting | **Vercel** | Serverless can't hold long websockets, so see §6.2 |
| DB + files | **Supabase** (Postgres + Storage), its own project | |
| Auth | **None for the demo.** Anonymous project id in `localStorage` + share links | Judges must be able to try it in one click |
| LLM | **Anthropic Claude**: `claude-sonnet-5-5` for brief extraction and the final pass; `claude-haiku-5-5` for fast live judging | Server-side only. Structured output validated with zod |
| Speech-to-text | Provider adapter. Candidates: **Sarvam** (Indic-first), **Deepgram** (streaming, multilingual), **OpenAI transcribe/realtime**, **ElevenLabs Scribe** | **Streaming is required** for live tick-off. Day-1 spike decides |
| Recording | Browser `getUserMedia` + `MediaRecorder`; takes stored in IndexedDB first | Uploading is optional and off by default |
| Doc parsing | Server-side PDF/DOCX → text | For uploaded briefs |

**Secrets:**
- Keep them in `.env.local`, server-side only, never in the client bundle.
- Keys: `ANTHROPIC_API_KEY`, `STT_PROVIDER` plus its key, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.
- Provide `.env.example`.

**Before using any provider API, read its current official docs.** Don't rely on memory for endpoints, streaming protocols, model names or prices. Record what you verified in `docs/DECISIONS.md`.

## 5. Repo layout

```
/app
  /             # home: New brand video / Try the demo
  /p/[project]  # brief, checklist, plan, record, takes/[take]
  /share/[id]   # read-only proof-of-delivery
  /api          # llm, stt-token, brief-parse, projects
/lib
  /stt /llm /store
  /match        # normalisation, exact/fuzzy matcher, semantic judge client (runs in a Web Worker where possible)
/components
/fixtures       # sample brief (NimbuFresh, fictional), test audio + expected.json
/docs           # FOUNDATION.md, SPEC.md, DECISIONS.md, QUESTIONS.md, DEMO_SCRIPT.md
```

## 6. Voice pipeline

### 6.1 Streaming STT interface

```ts
interface SttSession {
  start(stream: MediaStream, opts: { languageHint: 'hi-en' | 'en' | 'hi' | string }): Promise<void>;
  onPartial(cb: (seg: TranscriptSegment) => void): void;   // interim, may change
  onFinal(cb: (seg: TranscriptSegment) => void): void;     // stable
  stop(): Promise<TranscriptSegment[]>;
}
type TranscriptSegment = {
  id: string; text: string; startMs: number; endMs: number;
  words?: { w: string; startMs: number; endMs: number; conf?: number }[];
  confidence?: number; lang?: string; isFinal: boolean;
};
```

- Keep the **raw transcript** exactly as returned, and a separate **normalised** copy for matching (see SPEC §5.3).
- Feed the same audio track to the STT session and to `MediaRecorder`. Record the offset between the two start times and correct take timestamps with it.

### 6.2 Streaming on Vercel

Pick one:

1. **The client connects directly to the STT provider** using a short-lived token minted by `/api/stt-token`. This is preferred if the provider supports it.
2. A tiny **websocket relay** on Railway, Render or Fly.

### 6.3 Day-1 spike (about 2h, time-boxed)

1. Record 6 creator-style Hinglish clips on a mid-range Android phone in a noisy room. Each should include a brand name, a promo code ("NIMBU20", said as "nimbu bees" and as "nimbu twenty") and a URL.
2. Run them through 2–3 streaming STT providers.
3. Log the following in `docs/DECISIONS.md`:
   - time to first partial and to final;
   - whether code-mixed speech survives;
   - how codes and brand names come out;
   - word timestamps (yes or no);
   - price.
4. Pick a default provider and keep the adapter.

## 7. Data model (Postgres via Supabase)

```sql
projects(id uuid pk, title text, created_at timestamptz, share_slug text unique)
briefs(id uuid pk, project_id uuid fk, raw_text text, source text, created_at timestamptz)   -- source: paste | upload | voice
must_say_items(id uuid pk, project_id uuid fk, json jsonb)                                  -- schema in SPEC §5.1
beats(id uuid pk, project_id uuid fk, idx int, json jsonb)
takes(id uuid pk, project_id uuid fk, idx int, parent_take_id uuid null,                     -- pickups link to parent
      video_path text null, transcript jsonb, coverage jsonb, started_at timestamptz, ended_at timestamptz)
reports(id uuid pk, project_id uuid fk, json jsonb, share_slug text unique)
asr_confusions(id uuid pk, project_id uuid fk, heard text, canonical text)                  -- user-editable table
```

Validate every LLM output with zod before saving. If validation fails, retry once with the validation error, then show a friendly error.

## 8. LLM calling rules

- Prompts live in `/lib/llm/prompts/*.ts` as typed functions.
- Use structured output with a zod schema for every call.
- **Verbatim check:**
  - `sourceQuote` must be an exact substring of the brief.
  - `evidenceQuote` must be an exact substring of the transcript.
  - Both are compared after whitespace normalisation only. If either check fails, drop the item.
- In dev, log the model, latency and tokens for each call.
- **Latency budget:**
  - Live tick: within about 3s of the words being spoken.
  - Stop card: within 5s of pressing stop.
  - Brief extraction: under 15s.

## 9. UX principles

- Mobile first. It must work one-handed on a cheap Android phone.
- **Recording UI stays out of the way.** A thin checklist HUD sits at the top, a beat cue at the bottom, and cues are silent by default.
- **Show uncertainty honestly:** ✓ said · ? maybe (show what was heard) · ✗ not said · ⚠ forbidden claim said.
- No login wall. A **Try the demo** button loads the NimbuFresh sample brief.
- Privacy copy:
  - Video stays on the device by default.
  - Audio is sent for transcription.
  - A **Delete take** button is always available.
- Compliance helpers are labelled "helper, not legal advice", with a link to the ASCI guidelines.

## 10. Working rules for Claude Code

1. Work milestone by milestone: M0–M2 below, then B1–B6 in `SPEC.md`. Run each milestone's acceptance checks, then commit.
2. If something is ambiguous, pick the most reasonable option, log it in `docs/DECISIONS.md` (date, decision, why, how to undo), and continue.
3. Product questions go in **`docs/QUESTIONS.md`**, numbered: context, options, your recommended default, what you did meanwhile. The human takes the file back to the product chat and pastes the answers here.
4. Never commit secrets. Prefer boring, reliable choices, because the live link must survive judges for three days.
5. Keep `docs/DEMO_SCRIPT.md` current.

## 11. Setup milestones (do these first)

**M0. Spike (about 2h).** Streaming STT tests as in §6.3. Results go in `DECISIONS.md`.

**M1. Skeleton (about 2h).**
- Next.js app, with the Supabase schema migrated.
- `.env.example` in place.
- Deployed to Vercel with a public URL.
- Home page with **New brand video** and **Try the demo**.

**M2. Voice core (about 3h).**
- Mic and camera permission flow, with a fallback if denied.
- Streaming STT adapter.
- Live transcript component.
- Audio-only test page.

**Acceptance:**
- On a mid-range Android phone in Chrome, streaming partials for a Hinglish sentence appear within about 1.5s.
- The public URL works in incognito.
- No secrets in the client bundle.

## 12. Out of scope (roadmap only, mention in the pitch)

- An agency or MCN dashboard covering many creators and campaigns, with compliance reports.
- Several brand integrations in one video.
- Auto-checking that the ASCI on-screen label is actually present in the edited video (frame analysis).
- Direct marker export to Premiere and Resolve beyond CSV.
- Accounts, teams, billing.
