# OnCue (repo: sutradhar-record)

**Your script, live while you shoot. Never miss a paid line.** A voice-first record mode for creators:
- Paste or speak your own script. OnCue splits it into segments (Hook, Story, Brand ★, CTA…) with the pointers you must hit. You decide where the brand segment goes.
- While you record in English or Tanglish (Tamil-English, always shown in Latin script), it follows **which segment you're in** and ticks each pointer as you say it, in your own words.
- Before you stop, it warns you: *"you haven't said the promo code yet."*

- **Status:** second product in the Sutradhar family. Sutradhar Director is the Round 2 hackathon submission; Record is kept live for the finale and the roadmap.
- **Track:** Small business. Creators doing brand deals are micro-businesses.
- **Live link:** https://sutradhar-record.vercel.app
- **Demo video:** _not recorded yet._ The flow to film is [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md); try it yourself at [/try](https://sutradhar-record.vercel.app/try).

## The problem

- Brand deals are the main income for about half of India's monetising creators. *(Source: Kofluence estimate, 2025.)*
- A missed mandatory line (promo code, disclosure, claim) means a pickup shoot, another approval round, or a delayed second payment. Deals typically pay 50% upfront and 50% on approval. *(Agency guides put a reshoot at 25–35% of the fee. That figure is illustrative, not survey data.)*
- ASCI requires disclosures and found 78 of the top 100 creators in violation. Teleprompters follow your exact words, but they don't know what the brand required and don't follow meaning in Tanglish.

## Who pays

The creator. Estimated price to test: **₹299–499 a month**, against a deal fee where one reshoot can cost a quarter of the money. Roadmap buyer: talent agencies and MCNs that need proof of delivery across many creators.

## Why voice is essential

The creator is already talking to the camera. Typing a checklist mid-shoot is impossible, so the only workable interface is listening. OnCue matches **meaning in Tanglish** ("konjam kooda sakkarai illa" = sugar-free) and **exact codes in any form** ("nimbu irupathu" = NIMBU20). A wrong code ("nimbu thirty") is never ticked.

## Try it in 60 seconds

_The current demo is the chai-machine review sponsored by the made-up ChaiGPT. Steps 1–4 below describe it; the full script is in [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md)._

1. Open https://sutradhar-record.vercel.app/try → **Start shooting**. The chai-machine script loads, split into parts, with a ChaiGPT sponsor part (fictional brand).
2. **Record →**, then allow the mic. Talk through the script in English or Tanglish. The screen follows your segment and ticks pointers.
3. Skip the promo code. Hit stop: "Brand · NIMBU20 not said yet".
4. **Record a pickup**, say "code nimbu irupathu" → ✓. Then open the take log and tap **Share proof**.

No mic? Open [/sample](https://sutradhar-record.vercel.app/sample) (**Start the walkthrough** on the home page). It needs no mic and no API calls.

The full judge path is in [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md).

## How it works

- **Speech-to-text:** the browser connects directly to Deepgram Nova-3 (Tamil + English code-switching), or to ElevenLabs Scribe v3 Live, using a short-lived token from `/api/stt-token`. Audio is 16 kHz PCM from an AudioWorklet. Chrome's built-in speech recognition is the no-key fallback.
- **Matcher** (`lib/match`):
  - Normalisation: Tamil script → Latin (Tamil is never shown in Tamil script), Tamil and English number words → digits ("irupathi anju" → 25, "nimbu irupathu" → NIMBU20), spelling folds, an editable confusion table.
  - Codes, URLs and names: a deterministic matcher with **digits are sacred**.
  - Talking points and the disclosure: Claude Haiku 5.5 judges them live. At stop, Claude Sonnet 5.5 runs a final pass.
  - **Every evidence quote is checked server-side to be an exact substring of the transcript.**
- **Outputs:** a take log (timeline, brand-section span for the ASCI label, evidence with timestamps), a markers CSV and cut list for the editor, and a proof-of-delivery share page with 5-second audio clips.
- **Laptop first:** pick any webcam, capture card or virtual camera and mic. The camera sits beside a big script panel. Space starts and stops; arrow keys or a presentation clicker jump segments. Phones work too.
- **Privacy:** what leaves the device, and where it goes:
  - **Video:** never. It stays in the browser (IndexedDB).
  - **Audio:** streamed to the speech-to-text provider (Deepgram; ElevenLabs if configured) to be transcribed. 5-second audio clips are uploaded only when the creator taps **Share proof** and ticks the box.
  - **Brief, script, checklist and every take's transcript and coverage:** saved on our server (Supabase) automatically, about 1.5 s after each change, and sent to Anthropic's Claude to be checked (to Cerebras or Groq instead for the live judge, only if `JUDGE_PROVIDER` is set; production uses Claude). To stop this for one project, tick **Keep this project on this device only** on its Checklist page: the synced copy is deleted and nothing more is sent, except a take's results when you tap **Share proof**. Live checking still sends the transcript to Claude while you record.
  - **Write key:** each browser sends a random key (kept in localStorage) with every write; once migration `0003_write_key.sql` is applied, only the browser that created a project can change or delete its server copy.
  - **Delete this take** removes the take from the device and from the server, with its pickups, any proof page shared from it and that page's audio clips.
- **Stack:** Next.js 16 + Tailwind on Vercel, Supabase (Postgres + Storage), Anthropic Claude, Deepgram / ElevenLabs.

## Honest limits

- Speech recognition mishears brand names and codes. That's why an uncertain line shows **?** with what was heard, and a code is never ✓ unless every digit matches.
- The ASCI helpers are a **helper, not legal advice**. The proof page is not legal proof.
- One brand integration per video for now.
- Not yet tested with real creators; quotes go here once we have them.
- Noisy-room / cheap-Android testing: **not done yet.** No real recordings exist (`fixtures/audio/` is empty), so every accuracy number in these docs, including "0 false ✓", is from **simulated ASR** transcripts written by hand.
- The proof page is **self-reported**: the creator's device sends the transcript, and the server checks quotes only against that transcript. The page says so at the top.

## Roadmap

- Script-writing journey: build the script from scratch by talking it through with the AI.
- Agency and MCN dashboard across creators and campaigns.
- Several brands in one video.
- Checking that the on-screen label is actually present in the edited video.
- Premiere and Resolve marker export.

## Built by voice

**[Unconfirmed: Harsha to confirm or delete]** The build prompts for this project were dictated with **Wispr Flow** into Claude Code. The session-by-session record, with commit hashes, is in [`docs/VOICE_BUILD_LOG.md`](docs/VOICE_BUILD_LOG.md).

## Run locally

```bash
npm install
cp .env.example .env.local   # fill in keys
npm run db:migrate           # once, needs SUPABASE_DB_URL
npm run dev                  # http://localhost:3110
```

**Checks:**
- `npm run selftest`
- `npm run eval` (add `--no-llm` to skip Claude). It runs on simulated ASR transcripts, not real audio.
- `npm run typecheck`
- `npm run lint`

**Test pages:**
- `/test`: mic test.
- `/p/<id>/record?sim=1`: replays a scripted take with a fake camera.

More docs: [`FOUNDATION`](docs/FOUNDATION.md) · [`SPEC`](docs/SPEC.md) · [`HACKATHON`](docs/HACKATHON.md) · [`DECISIONS`](docs/DECISIONS.md) · [`QUESTIONS`](docs/QUESTIONS.md)
