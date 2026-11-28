# Sutradhar Record

**Never miss a paid line.** Paste or speak a brand brief. Sutradhar extracts every must-say line, quoted verbatim from the brief. Record your video naturally, in Hinglish, and lines tick ✓ live as you say them. If you miss one, it warns you before you stop. You get a take log for your editor and a proof-of-delivery page for the brand.

Built for the *India Runs on Voice* hackathon. Docs: [`docs/FOUNDATION.md`](docs/FOUNDATION.md), [`docs/SPEC.md`](docs/SPEC.md), [`docs/DECISIONS.md`](docs/DECISIONS.md), [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md).

## Run locally

```bash
npm install
cp .env.example .env.local   # fill in keys
npm run db:migrate           # once, needs SUPABASE_DB_URL
npm run dev                  # http://localhost:3110
```

The app works without keys, with reduced function:
- **Try the demo:** runs from seed data with no keys.
- **Speech recognition:** falls back to Chrome's built-in engine.
- **Meaning-based lines:** need `ANTHROPIC_API_KEY`.
- **Share links:** need Supabase.

## Checks

```bash
npm run selftest   # normaliser + exact-matcher unit checks
npm run eval       # SPEC §10 test set through the live pipeline (add --no-llm to skip Claude)
npm run typecheck
npm run lint
```

`/test` is the mic test page. `/p/<id>/record?sim=1` replays a scripted take with a fake camera, so you can test without a mic.

## How it works

- **STT:** browser → Deepgram Nova-3 (or ElevenLabs Scribe v3 Live), connected directly with a short-lived token from `/api/stt-token`. Audio is 16 kHz PCM from an AudioWorklet.
- **Matcher** (`lib/match`):
  - Normalisation: Devanagari → Latin, Hindi and English number words → digits, spelling folds, a confusion table.
  - Exact items: a deterministic matcher where digits must match exactly.
  - Meaning-based items: Claude Haiku 5.5 judges them live.
  - At stop: Claude Sonnet 5.5 runs a final pass.
  - Every evidence quote is checked server-side to be an exact substring of the transcript.
- **Storage:** projects live in `localStorage` and video in IndexedDB; video never leaves the phone. Supabase stores synced projects and share pages.
