# Next features (planned 29 Nov 2026)

You can read this without the conversation behind it. It lists what we'll build after the four review-fix PRs (A–D, see the 29 Nov entries in `DECISIONS.md`), why each feature belongs, and what we're parking. Each feature comes from a measured problem in the review or a gap in `HANDOFF.md` §5.

The running example is **Meera**, a Hindi-English creator shooting a skincare video sponsored by "GlowLab" (made up), code **GLOW15**. She has never used OnCue before.

## PR E: works for any creator

### N1. Language picker: English, Tanglish, Hinglish
- **Problem:** speech-to-text is fixed to Tamil + English (`app/api/stt-token`). Meera's Hindi gets read as Tamil. The Hindi number words already exist in `normalize.ts`, but they lose to Tamil on every collision ("tera" is 13 in Hindi).
- **What it does:** a picker on the setup screen. The default comes from the browser language, so Tamil browsers still get Tanglish. The choice sets the Deepgram language hints and loads only that language's number words, negators and cue words.
- **Guard:** language packs never mix, so a Hindi word can't change a Tamil take.

### N2. "What OnCue is listening for" preview
- **Problem:** the review measured false misses on prices ("one ninety nine") and on number words. Each item already has `spokenForms`, but the creator never sees them.
- **What it does:** under each must-say line on the checklist, it lists how OnCue expects to hear it: *glow fifteen · glow pandrah · G-L-O-W one five*. Meera can tap "+ add how I say it".
- **Guard:** an added form must still match digit for digit, so "glow fifty" can't be added for GLOW15.

### N3. "I said it": one tap teaches a mishearing
- **Problem:** the mishearing table was global and full of NimbuFresh rows (accuracy S3-3; PR B moves them into the demos). The per-project editor exists, but it's hidden on the checklist page.
- **What it does:** on a ? line after a take, Meera taps "I said it", sees "heard: glow lap → GlowLab", and confirms. The pair goes into her project's confusions, and to Deepgram as a keyterm.
- **Guard:** it never changes the take already shot (no false "done"). It only affects later takes, and never codes or digits.

## PR F: the editor's job

### N4. Pick the kept take in the take log, plus Premiere/Resolve markers per part
- **Problem:** `HANDOFF.md` §5.3 says you can't pick a different kept take from the take log, and there's no per-part editor export. Premiere/Resolve marker export is on the README roadmap. `lib/exports.ts` already builds CSV markers and a cut list.
- **What it does:** a "Keep this take" control in the take log. Then one marker file per part: Resolve marker CSV/EDL and Premiere marker XML.

### N5. Off-script nudge in part mode
- **Problem:** whole-video mode has an amber "off script" nudge. Part mode, the main flow now, doesn't (`HANDOFF.md` §5.3).
- **What it does:** after about 15 s with no point covered in the current part, the cue strip turns amber: "Back to: <next point>".

## PR G: measure it, don't guess

### N6. Ops page: tick speed and cost per take
- **Problem:** the review had to estimate cost, because production logged no tokens. PR A adds the logs. Tick speed lives in `coverage.timing` and can only be read with `scripts/recent-takes.ts`.
- **What it does:** `/ops`, behind an `OPS_SECRET` env value. It shows words→✓ p50/p90 by how it ticked (local, AI, final), judge ms, tokens and estimated $ per take, and today's budget use.
- **Guard:** numbers only. No transcripts, and takes are numbered 1..N.

### N7. Real-audio test clips
- **Problem:** "0 false ✓" is measured on hand-typed transcripts, and `fixtures/audio/` is empty (QUESTIONS Q2).
- **What it does:** a dev-only capture mode saves the 16 kHz audio plus a labelled expected result. The eval replays the clips through Deepgram and reports real-audio results separately from simulated ones.
- **Guard:** only voices of people who agreed. Clips stay out of git unless the speaker says yes.

## Parked, and why
- **Server-signed proof:** the transcript would have to stream through our server (a new relay, with cost and latency not yet measured).
- **Agency / MCN dashboard:** needs logins and teams. Build it after the write key, and when an agency asks.
- **Several brands in one video:** changes the data model. Get one brand right for any creator first.
- **Disclosure label in the edited video:** needs video analysis of the final cut.
- **Writing the script by talking it through:** a good idea, but it fixes nothing we found. It comes after N1–N3.
- **Pre-shoot brief self-test** (auto-generated near-miss phrases per brief): depends on PR B's matcher fixes.

## How these get built
The three PRs start from a branch that combines fix PRs A–D, so nobody builds on the old, unfixed matcher. Each PR targets `neubrutal`, lists the files it touched, and logs its choices here and in `DECISIONS.md`.
