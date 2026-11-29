# CLAUDE.md: Sutradhar Record

You are building **Sutradhar Record**, a voice-first record mode for creators, for the "India Runs on Voice" hackathon. A creator pastes or speaks a brand brief, records naturally, and it ticks off every must-say line live and warns about missed ones. The submission deadline is 30 Nov 2026, and the live link must work until 2 Dec 2026. This is a **standalone project**: it shares no code, database or deployment with Sutradhar Director.

## Read first, in this order
0. `docs/HANDOFF.md`: where things stand now, how to run it, branches and deploys, what's open (start here if you're new to the repo)
1. `docs/FOUNDATION.md`: thesis, stack, data model, streaming voice pipeline, working rules
2. `docs/SPEC.md`: product spec, matcher, milestones B1–B6, test set, demo script

## Non-negotiables
- **Never falsely say "done."** A line gets ✓ only with strong evidence. Digits in codes and prices must match exactly. When unsure, show ? and what was heard.
- **Verbatim evidence only:** every `sourceQuote` and `evidenceQuote` must be an exact substring, checked server-side.
- Video stays on the device by default. No secrets in client code. Read provider docs before using any API, and log what you verified in `docs/DECISIONS.md`.
- The live demo must work in one click with no login, including in incognito, on a mid-range Android phone in Chrome.

## How to work
- Go milestone by milestone: M0–M2, then B1–B6. Run each milestone's acceptance checks, including `npm run eval` on the test set, then commit.
- When something is ambiguous, pick the most reasonable option, log it in `docs/DECISIONS.md`, and keep going.
- Questions for the product owner go in `docs/QUESTIONS.md`, numbered, each with context, options, your recommended default, and what you did meanwhile. The human takes the file to the product chat and pastes the answers back.
- Keep `docs/DEMO_SCRIPT.md` current.
