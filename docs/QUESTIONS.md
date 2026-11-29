# Questions for the product owner

Take this file to the product chat and paste the answers back here. Each question has a default that the build already follows.

---

## Q1. Which product gets the one submission? (ANSWERED 29 Nov 2026)

- **Answer:** (b) **Sutradhar Director** is the Round 2 submission. Record (OnCue) stays live and stable for the finale and the roadmap. See `docs/DECISIONS.md`, "2026-11-29: Submission choice". The text below is kept for history.

- **Context:** FOUNDATION §1 allows one submission per entrant. Sutradhar Record and Sutradhar Director are being built in parallel.
- **Options:**
  - (a) Submit Record.
  - (b) Submit Director.
  - (c) Decide on 30 Nov based on which demo is more reliable on a cheap Android phone.
- **Recommended default:** (c). Both builds keep going, and we pick on the morning of 30 Nov using the eval numbers and the live-link check.
- **Meanwhile:** building Record to full spec.

## Q2. Real test recordings

- **Context:** SPEC §10 asks for 10 real 1–3 minute clips recorded on a mid-range Android phone, with 2–3 speakers. Claude can't record them.
- **Options:**
  - (a) You record them with the script in `fixtures/RECORDING_SCRIPT.md` and drop the files into `fixtures/audio/` with the names given there.
  - (b) Ship with simulated-ASR transcripts only.
- **Recommended default:** (a), even if only clips 1–4 and 7 get recorded. Meanwhile `npm run eval` runs on hand-written simulated-ASR transcripts (realistic mishearings included), and it automatically switches to real audio for any clip it finds.
- **Meanwhile:** simulated transcripts in `fixtures/transcripts/`. Still open on 29 Nov: no real clips yet, so every eval number quoted in the docs ("0 false ✓" included) is **simulated ASR** and is labelled that way.

## Q3. Should a semantic item ever ✓ live, or only after the final pass? (SPEC §14)

- **Default followed:** a semantic item ✓s live only with a high-confidence, server-verified quote. The final pass can downgrade it.

## Q4. Audio snippets on the proof page

- **Context:** the proof page needs playable 5-second audio clips, but video stays on the device by default.
- **Options:**
  - (a) Upload only the 5-second audio snippets, and only when the creator taps **Share proof** (with a consent line).
  - (b) Never upload audio; the proof page shows text only.
- **Recommended default:** (a).
- **Meanwhile:** built as (a).
