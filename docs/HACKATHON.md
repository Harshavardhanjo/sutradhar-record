# HACKATHON.md: Rules and constraints for this build (supplement)

> **For Claude Code:** this file adds the hackathon rules to the existing `docs/FOUNDATION.md` and `docs/SPEC.md`. It applies to both repos: Sutradhar Record and Sutradhar Director. Read it now. Where it conflicts with FOUNDATION or SPEC, **this file wins**. Items marked **[CONFIRM]** are not public. The human must copy them from the hackathon dashboard and paste them into §2.

## 1. Official facts (from the public rules page and press, as of 28 Nov 2026)

- **Event:** "India Runs on Voice", organised by Scaler and Wispr Flow. Prize pool ₹30 L across 15 teams: 1st ₹7 L, 2nd ₹5 L, 3rd ₹3 L, 4th–15th ₹1.25 L each. Winners also get 12 months of Flow Pro.
- **Core rule:** build voice-first tools for India, and build them hands-free with Wispr Flow, "by talking, not typing". Flow types wherever the cursor is, so it works with any editor or AI tool (the FAQ names ChatGPT, Claude and Cursor). It detects language mid-sentence, so builders can switch between Hindi and English as they talk.
- **Prize eligibility (Round 1 wording):** "Use Wispr Flow for your submissions to qualify." Builders install Wispr Flow and sign in with the same email they registered with. The public pages don't describe any other verification. The Wispr Flow sign-in is the evidence.
- **Five tracks:**
  1. Civic services
  2. Healthcare
  3. Education
  4. Small business (e.g. voice bookkeeping for shopkeepers)
  5. Everyday access
- **Round 2, the build:**
  - The public page says everyone gets the same problem statement (released 27 Nov).
  - Teams build their answer by voice, solo or up to 3.
  - Shortlist on 2 Dec.
  - Round 3 is a 24-hour in-person finale on 13 Dec at Scaler, Bengaluru, in front of Wispr leadership, AI founders and investors (Nexus Venture Partners, Together Fund).
- Teams are locked after the first submission.
- **Languages:** any Indian language.

**Conflicts to resolve on the dashboard [CONFIRM]:**

- **Deadline:** the public page and press say the Round 2 build is due **29 Nov**. The team's submission form showed 30 Nov. Treat **29 Nov, 11:59 pm IST** as the working deadline until the dashboard confirms otherwise.
- **Problem statement:** the public page says one common problem statement. The team's form offered "An extension of my Round 1 idea" or "A new idea". Whatever the statement says decides how this product must be framed. Paste it into §2.

## 2. Round 2 details from the dashboard [CONFIRM: human pastes here]

```
Problem statement (verbatim):
<paste>

Track chosen:
<paste>

Submission form fields (every field, verbatim, with limits):
<paste>

Required artefacts (live link? repo? demo video + max length? deck? description word limit?):
<paste>

Judging criteria (if shown):
<paste>

Deadline (date + time + timezone):
<paste>

Live link must stay public until:
2 Dec 2026 (team's form). Keep it up through 13 Dec in case of the finale.
```

**Until §2 is filled in, assume:**

- **Track = Small business.**
  - Record: creators are micro-businesses earning from brand deals.
  - Director: independent ad film houses are small businesses that win work through pitches.
- **Submission type = A new idea** (the team's Round 1 idea was a different product).
- **Required items** = a live link, a public repo, a short demo video, and a written description.

## 3. Only one submission per team

The rules allow one Round 2 submission. These two repos are separate products, but only one can be submitted.

- **Decided (29 Nov, by the human in the Director session): Sutradhar Director is the Round 2 submission.**
- **Sutradhar Record is the second product.** Keep it working and stable (preview-first changes, no risky production pushes) so it can be shown at the finale or as the roadmap. Don't tag `submitted-r2` in this repo.

## 4. Building by voice (how Claude Code should behave)

The human dictates prompts into Claude Code with Wispr Flow. So:

1. **Expect dictated, Hinglish, sometimes mis-heard prompts.**
   - "Whisper Flow" or "whisper" means Wispr Flow.
   - "brother", "sutra dar" or "sutradar" means Sutradhar.
   - "teleprompter thing" means Sutradhar Record.
   - "director thing" means Sutradhar Director.
   - When a prompt is ambiguous, ask one short question. When it's clear, just do it. Keep your replies short and skimmable, because the human may be listening or glancing rather than reading closely.
2. **Keep `docs/VOICE_BUILD_LOG.md`** as evidence of building by voice. After each work session, append:
   - date and time;
   - a 1-line summary of each request the human gave;
   - what you built or changed;
   - the commit hash.

   Log only what actually happened in the session. Never invent entries. Don't claim dictation you can't see; the human confirms in the README that prompts were dictated with Wispr Flow.
3. **README section "Built by voice":** a short paragraph saying the build prompts were dictated with Wispr Flow into Claude Code, plus a link to `docs/VOICE_BUILD_LOG.md`. The human edits it to be accurate.
4. Never put the human's Wispr Flow account email, or any personal detail, in the repo.

## 5. Wispr Flow inside the product (optional; check before relying on it)

Wispr Flow has an official developer API at https://api-docs.wisprflow.ai. It offers REST and WebSocket speech-to-text, API-key or client-side JWT auth, and a warm-up endpoint to cut latency. Using it as the product's voice layer would show the Wispr judges the product is "powered by Flow". But:

- **First check access and terms** in the official docs: how to get a key, pricing or usage limits, and Hindi/Hinglish support. Log the findings in `docs/DECISIONS.md`. If you can't get a key within about 1 hour, don't block on it. Keep the current speech-to-text provider and note it.
- **Check what the output looks like.** Flow is built for polished dictation and may clean up speech: removing filler words, fixing grammar, formatting. That conflicts with the verbatim rules: Director's locks, and Record's evidence quotes and digit checks. Use Flow only if the API returns raw, unedited words with timestamps, or limit it to places where cleaned-up text is fine. For example, in Director it could display the director's notes, as long as locks are still checked against a raw transcript.
- **Do not use any unofficial or reverse-engineered "Wispr Flow SDK"** found on GitHub or npm. They ask for account email and password and copy the desktop client's behaviour, which risks breaking Wispr's terms and leaking credentials.
- Add `wispr` as one more provider behind the existing speech-to-text adapter interface. Nothing else changes.

## 6. Live link rules (judges will poke it for days)

- **Production URL is frozen.**
  - Submit one stable production URL.
  - After submission, push only fixes that have been tested on a preview deploy.
  - Never push half-finished features to production.
  - Tag the submitted commit as `submitted-r2`.
- **No login, one click.** The Try the demo path must work in incognito on a mid-range Android phone in Chrome, and on desktop Chrome.
- **Cost and abuse guard:**
  - Rate-limit the API routes per IP (e.g. 30 LLM calls a minute, 10 recording sessions an hour).
  - Cap recording length (e.g. 5 minutes in Record).
  - Set spend limits on every provider dashboard.
  - If a limit is hit, show a friendly "demo is busy, try again in a minute" message, never a stack trace.
- **Graceful failure:** if speech-to-text or the LLM fails, show a clear retry. Keep a pre-recorded sample take (Record) or a sample project (Director) that opens without any API call, so judges always see something.
- **Uptime:** add a simple `/api/health` route and check it each morning until 13 Dec.
- **Mic permissions:** explain why mic or camera access is needed before the browser prompt appears, and show a fallback if it's denied.

## 7. What the judges care about (build and demo checklist)

From the public rules plus the judges' public profiles (Wispr India leadership, Scaler, Together Fund and other investors):

- [ ] Voice is the main interface, not an add-on. The core action is impossible or much worse by typing.
- [ ] Works in noisy Hinglish on a cheap Android phone. Test it on one and say so in the README.
- [ ] Output the user doesn't have to edit: the checklist, take log and shot cards are usable as they are.
- [ ] A clear payer and a rupee figure in the README, labelled as an estimate where it is one.
- [ ] Real users: if the team tests with 3–10 real creators or directors before submitting, put their short quotes, with permission, in the README.
- [ ] Honest limits: speech-to-text mistakes, what the product won't claim, privacy.

## 8. Submission kit (prepare in the repo; the human submits)

1. **`README.md`** (top of the repo):
   - one-line pitch;
   - track;
   - the problem in 3 lines, with sources;
   - who pays;
   - how voice is essential;
   - live link;
   - demo video link;
   - how to try it in 60 seconds;
   - tech stack;
   - the "Built by voice" section;
   - limits;
   - roadmap.
2. **`docs/DEMO_SCRIPT.md`:** the exact click path, already specified in SPEC.
3. **Demo video:** record the DEMO_SCRIPT flow on a real phone, real voice, in Hinglish, with no cuts that hide failures. Keep it under the form's limit **[CONFIRM]**. If no limit is given, aim for 2 minutes or less.
4. **Screenshots:** 3–5, in `docs/screenshots/`.
5. **Description text for the form:** draft it in `docs/SUBMISSION_TEXT.md` within the form's word limit **[CONFIRM]**. The human dictates the final version with Wispr Flow.

## 9. Final checklist before submitting

- [ ] §2 is filled in from the dashboard, and the product framing matches the problem statement and track.
- [ ] The deadline is confirmed. Submit at least 2 hours early.
- [ ] Production URL tested in incognito on Android and desktop. Demo path works with no login.
- [ ] Rate limits and spend caps are on. Health route is green.
- [ ] README, demo video, screenshots and submission text are done.
- [ ] `VOICE_BUILD_LOG.md` is current. README "Built by voice" is accurate.
- [ ] No secrets or personal emails in the repo (search for `sk-`, `key`, `@`).
- [ ] The submitted commit is tagged `submitted-r2`, and production is frozen.

## Sources

- Rules page: https://hackos.scaler.com/wispr/
- Launch press release (PTI, via Business Standard): https://www.business-standard.com/content/press-releases-ani/scaler-and-wispr-flow-launch-india-runs-on-voice-a-nationwide-hackathon-to-build-voice-first-solutions-for-bharat-126111800911_1.html
- Wispr Flow API docs: https://api-docs.wisprflow.ai
