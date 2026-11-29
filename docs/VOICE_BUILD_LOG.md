# Voice build log

Evidence of building by voice (HACKATHON §4). Each entry records:
- **Request:** the request Claude Code received;
- **Built:** what was built or changed;
- **Commits:** the commit hashes.

**What is and isn't known:**
- Only real entries. Claude Code can't see whether a prompt was dictated or typed.
- Requests in this build reach this session through a coordinating Claude Code session that relays the human's instructions. That is noted per entry.
- The human confirms in the README that the prompts were dictated with Wispr Flow.

---

### 2026-11-28 (afternoon IST): session 1, build from spec
- **Request (relayed from the coordinating session):** "Build Sutradhar Record from CLAUDE.md, FOUNDATION and SPEC: milestones M0–M2 then B1–B6, run acceptance checks including `npm run eval`, commit after each, push to origin. Tell the user which keys are needed. Coordinate STT findings with the Director session."
- **Built:**
  - Next.js 16 app on port 3110 with home, brief, checklist, plan, record, take log, share and mic-test screens.
  - Matcher core: Devanagari transliteration, Hindi and English number words, exact matcher where digits must match exactly, coverage engine.
  - STT adapters: Deepgram and ElevenLabs connected directly from the browser with short-lived tokens, plus a Web Speech fallback.
  - LLM services: brief extraction, live judge, final pass and plan, with server-side checks that every quote is verbatim.
  - Supabase schema; local-first storage.
  - 10-clip eval set and `npm run eval`.
  - `?sim=1` end-to-end test mode.
  - Deepgram temporary-key fallback.
- **Checks:**
  - `npm run selftest` passes.
  - `npm run eval` with the LLM off, on simulated ASR transcripts: exact items 30/30, 0 false ✓, forbidden claims 2/2.
  - Sim flow verified in the browser: record → stop card → pickup → take log.
- **Commits:** `fb2f7ca`, `b5b9d78`, `69bab29`, `0389b18`.

### 2026-11-28 / 29: session 1 continued, hackathon rules
- **Request (relayed from the coordinating session):** "Read docs/HACKATHON.md, which overrides FOUNDATION and SPEC. Deadline is 29 Nov 11:59 pm IST. Record is the default submission. Check the Wispr Flow API (1 h). Add rate limits, a 5-min cap, busy errors, a sample take, a mic explainer, this log and a README 'Built by voice' section."
- **Built:**
  - Wispr Flow API check, logged in DECISIONS.md and shared with the Director session. Verdict: gated access, no word timestamps, edited output, so not used for live ticking.
  - Per-IP rate limits on every API route, with friendly "demo is busy" errors.
  - 5-minute recording cap with a countdown.
  - Mic/camera explainer shown before the browser prompt.
  - Sample take that opens with no API calls.
  - README submission sections.
- **Commits:** `daed1be`

### 2026-11-28 (evening IST): session 1 continued, deploy and keys
- **Request (from the human, directly):** "vercel login is done".
  - **Built:** linked the Vercel project and deployed production at https://sutradhar-record.vercel.app. Verified it is public with no login, and that the sample take loads.
  - **Commit:** `b21435a`.
- **Request (relayed from the coordinating session):** "Deepgram key added. Check streaming works locally on 3110, add it to Vercel production and preview, redeploy."
  - **Built:** verified the Deepgram bearer-JWT browser auth live; first partial ~1.2–1.5 s. Set the Vercel env vars and redeployed.
  - **Commit:** `3733e12`.
- **Request (relayed; the human then said "Please resume" and "Server में API key value add"):** "Run the migration, verify LLM + DB, push the Anthropic and Supabase keys to Vercel, redeploy, confirm health."
  - **Built:**
    - Ran the migration.
    - DB check with the new Supabase key format.
    - Pushed the env vars to Vercel; `/api/health` now shows llm, db and stt all on.
    - Full flow tested on the live site in sim mode: live ticks → stop card → pickup → take log → share page with audio clips.
    - Tightened the brief-extraction prompt.
    - Share speed fix.
  - **Checks:** `npm run eval` with the LLM on (results in the next commit message).
