# Handoff: OnCue (repo `sutradhar-record`)

Written 29 Nov 2026 for a new teammate and their Claude Code. Read this first; it tells you what exists, how to run it, how we work, and what's open. For depth, follow the links into the other docs.

> **For Claude Code:** read this whole file, then `CLAUDE.md`, `AGENTS.md` (Next.js 16 is not the Next.js you know), and the last few entries of `docs/DECISIONS.md`. Then ask your human what they want to build or fix. Don't start changing things before that.

---

## 1. What OnCue is

A voice-first "record mode" for video creators who do brand deals.
- The creator pastes or speaks a script and the brand brief.
- OnCue splits it into parts (Hook, Review, Sponsor ★, Outro…), each with the points to hit and the brand lines that must be said exactly (code, link, disclosure).
- They shoot **part by part**. While they talk, OnCue listens (streaming speech-to-text), shows a short cue for the next point under the camera, and **ticks each point as they say it, in their own words**.
- After each take it gives a verdict: all said → keep it; otherwise what's missing (with what was heard), and a retake.
- At the end there's a report and a take log with timestamps for the editor.

The core promise: **never falsely say "done."** Codes and prices must match digit for digit ("CHAI 24" never ticks CHAI42). When unsure it shows **?** and what it heard.

- **Live site:** https://oncue-app.vercel.app (runs `main`). The original https://sutradhar-record.vercel.app still works: both are production domains of the same Vercel project.
- **Hackathon:** "India Runs on Voice" (Scaler × Wispr Flow). Our team's Round 2 submission is the sister project, **Sutradhar Director**. OnCue is kept live for the finale and the roadmap. The live link must keep working until 2 Dec 2026. Rules: `docs/HACKATHON.md`.
- **Languages:** English and Tanglish (Tamil in Latin script). Tamil script is never shown.

## 2. Get it running

```bash
git clone git@github.com:Harshavardhanjo/sutradhar-record.git
cd sutradhar-record
git checkout neubrutal        # current work lives here, see §4
npm install
# put the .env.local you were sent in the repo root (never commit it; .env* is gitignored)
npm run dev                   # http://localhost:3110
```

**`.env.local` keys** (names only; the owner sends the file):

| Key | What for |
|---|---|
| `ANTHROPIC_API_KEY` | Brief parsing, prep (cues/openers), live judge, final pass |
| `STT_PROVIDER` (`deepgram`) + `DEEPGRAM_API_KEY` | Streaming speech-to-text. The browser gets a short-lived token from `/api/stt-token`. |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Synced projects and takes, share pages, proof audio snippets |
| `SUPABASE_DB_URL` | Only for `npm run db:migrate` (migrations 0001–0003 are applied to the live database as of 30 Nov; don't re-run casually) |
| `OPS_SECRET` | The key for `/ops?key=…` (tick speed and cost per take). Set on Vercel production; unset or under 16 characters → `/ops` is a 404 |
| `LOG_IP_SALT` | Salt for the hashed IPs in the per-call logs. Set on Vercel production |
| `SUPABASE_JWKS_URL`, `VERCEL_OIDC_TOKEN` | May be in the file; the code doesn't use them |

Optional ones are documented in `.env.example`: ElevenLabs, a faster judge via Cerebras/Groq, and `LLM_LOG`.

The keys are **shared with the live site**. AI calls cost the owner money, and Supabase is the production database. So:
- Don't run load tests.
- Don't wipe tables.
- Don't print keys in logs or chat.

**Checks** (run before every commit; `CLAUDE.md` asks for them per milestone):

```bash
npm run selftest     # matcher/normaliser/engine unit checks
npm run eval         # 10-clip test set on simulated ASR transcripts; add --no-llm to skip Claude
npm run typecheck
npm run lint
```

**Handy pages and flags:**
- `/try`: the judge's own shoot, a funny chai-machine review sponsored by the made-up "ChaiGPT". This is the main demo now.
- `/sample`: interactive walkthrough with two recorded samples. It needs no mic and no API calls.
- `/test`: mic test.
- `/p/<id>/record?sim=1`: replays a scripted take with a fake camera. No mic is needed, but it still calls the judge.
- `?debug=1` on the record screen: shows the tick latency readout.

## 3. Architecture, in one screen

- **Stack:**
  - Next.js 16 App Router (Turbopack), React 19, Tailwind 4, TypeScript, zod.
  - Supabase (Postgres + Storage).
  - Anthropic: Claude Haiku 5.5 for the live judge; Claude Sonnet 5.5 for prep, brief and the final pass.
  - Deepgram nova-3 streaming STT: endpointing 150 ms, utterance end 1000 ms, multi-language with Tamil/English hints.
  - Hosted on Vercel.
- **Data lives on the device first** (`lib/store/local.ts`, localStorage + IndexedDB for video). Projects and takes sync to Supabase via `/api/projects` automatically (the brief, script, checklist and every take's transcript and coverage), and transcripts go to Anthropic for checking. **Video never leaves the device.** Audio goes only to the STT provider. 5-second proof clips are uploaded only when the creator taps Share proof. The sync sends the whole project; a take missing from it is deleted on the server with its pickups, proof pages and clips (`lib/store/server.ts`). A project can be set to "this device only" on its Checklist page (`sr:localonly:<id>` in localStorage): the synced copy is deleted and the sync skips it. Every write sends a per-browser key (`x-oncue-write-key`); the server enforces it only once `supabase/migrations/0003_write_key.sql` has been applied.
- **Voice pipeline:**
  - Mic → AudioWorklet (16 kHz PCM) → Deepgram websocket straight from the browser (`lib/stt/client.ts`).
  - Interim and final transcripts are fed to the engine.
  - Webspeech is the no-key fallback.
- **The matcher, `lib/match/`** (the heart of the product; read `docs/SPEC.md` §5):
  - `normalize.ts`: folds Tamil, Hindi and English number words to digits ("irupathu" → 20). Watch for collisions with real words: "chhai" (Hindi 6) used to fold to "chai" and broke "Chai42", so it was removed.
  - `exact.ts`: codes, URLs and names. **Digits are sacred.**
  - `segments.ts`: script-pointer word overlap and the "which part am I in" tracker.
  - `engine.ts` (`CoverageEngine`):
    - Runs local exact and script matching on every partial and final.
    - Asks the AI judge (`/api/judge`, `lib/llm/fastJudge.ts`) about meaning-type lines. Up to 2 calls can be in flight, the second starting ≥ 700 ms after the first.
    - Ticks from in-progress text are **provisional** and confirmed or dropped when the final text arrives.
    - **Only final text with a verbatim quote is ever saved.**
- **Server routes** (`app/api/*`):
  - `judge`: live; rate-limited at 120/min/IP.
  - `final`: pass at stop.
  - `prep`: cues and openers, before the shoot.
  - `brief`, `brief-parse`, `script`, `plan`: setup.
  - `stt-token`, `projects`, `share`, `health`.
  - Every evidence quote is **checked server-side to be an exact substring** of the transcript.
- **Screens** (`app/p/[project]/…`): `brief` → `script` (plan: parts, cues, openers) → `record` (shot list, before-take brief + framing/light/sound check, live prompter, verdict) → `takes/[take]` (take log) → `report` (how the shoot went, how the AI helped). Plus `checklist`, `plan`, and `app/share/[slug]` (proof page).
- **Demo content:**
  - `lib/chai.ts`: the chai script, items, prepared cues, and the `/try` read-aloud text (`CHAI_READ`).
  - `lib/demo.ts`: the older NimbuFresh demo, kept only because the eval fixtures use it.
  - `lib/samples/*`: the two `/sample` recordings.
- **Look:** neubrutalist "studio".
  - Cream paper `#fff6e5` with ink `#111`, thick outlines, hard offset shadows, stickers. Pop colours: pink CTA, yellow brand/highlight, mint ticks, blue info, red REC.
  - Fonts: Bricolage Grotesque for display, Public Sans for body, Geist Mono for timecodes.
  - The record screen stays dark (the `.stage` scope).
  - Tokens are remapped onto Tailwind's zinc scale in `app/globals.css`, with `.nb-card`, `.nb-btn`, `.nb-flat` and `.sticker` there too.
  - Note: `docs/DESIGN.md` still describes the older dark "pro camera" look. The neubrutal entry in `docs/DECISIONS.md` is current.

## 4. Branches, deploys, and how we work together

- **`main`** = what the live site runs (389db4d). Don't push to `main` directly.
- **`neubrutal`** = current work, 6 commits ahead of `main`: the restyle, the chai demo and `/try`, the report, the before-take brief, faster AI ticks, and the font. It isn't live yet.
- **Your work:** branch off `neubrutal` (e.g. `yourname/feature`), push, and open a PR into `neubrutal`. Keep PRs small and focused. The owner's Claude may be working on `neubrutal` at the same time, so pull often and say in the PR which files you touched.
- **Deploys:** Vercel is **not** connected to GitHub. Pushing deploys nothing. The owner deploys from their machine with the Vercel CLI: first a preview, then production only when the owner says "Promote to live" (fast-forward `main`, push, `vercel deploy --prod`). The free plan allows 100 deploys a day, and we hit that on 28 Nov.
- **To let someone try your local build** (a friend, a phone, a judge), use a Cloudflare quick tunnel. See §4a.

**Rules from `CLAUDE.md` that bind every change:**
- Never falsely tick.
- Verbatim evidence only.
- Video stays on the device.
- No secrets in client code.
- One click, no login, works in incognito on a mid-range Android phone in Chrome.
- Read provider docs before using an API, and log what you verified in `docs/DECISIONS.md`.

**Docs to keep current:**
- `docs/DECISIONS.md`: log every non-obvious choice with the date and why. Read the recent ones; they explain most "why is it like this?" questions.
- `docs/DEMO_SCRIPT.md`: update it when the demo flow changes.
- `docs/QUESTIONS.md`: open product questions, each with a recommended default.

**Content rules:**
- No real brands as sponsors.
- A real creator's video only if it's CC BY: YouTube embed, credit, "Not affiliated with or endorsed by the creator".

## 4a. Cloudflare tunnel: share your local build with a public HTTPS link

A Cloudflare *quick tunnel* gives your local dev server (`localhost:3110`) a random public HTTPS address like `https://some-random-words.trycloudflare.com`.
- It needs no Cloudflare account, no login and no DNS.
- It's how we test on a real phone, or let a friend try a build before it's deployed.
- HTTPS matters: browsers only allow the mic and camera on HTTPS or on localhost. A phone on your Wi-Fi opening `http://<your-ip>:3110` gets no mic, but the tunnel link works.

**1. Install `cloudflared` once:**

| OS | Command |
|---|---|
| Windows | `winget install --id Cloudflare.cloudflared` (then open a new terminal; the exe lands in `C:\Program Files (x86)\cloudflared\`) |
| macOS | `brew install cloudflared` |
| Linux | Use the package from https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/ |

Check it with `cloudflared --version`.

**2. Start the dev server, then the tunnel** (two terminals):

```bash
npm run dev                                                  # terminal 1: http://localhost:3110
cloudflared tunnel --no-autoupdate --url http://localhost:3110   # terminal 2
```

After a few seconds, terminal 2 prints a box with the `https://….trycloudflare.com` URL. Open it once yourself before you send it.

On Windows, if `cloudflared` isn't on PATH yet, use the full path: `"C:\Program Files (x86)\cloudflared\cloudflared.exe" tunnel --no-autoupdate --url http://localhost:3110`.

To run it in the background and pick up the URL from a log:

```bash
cloudflared tunnel --no-autoupdate --url http://localhost:3110 > cf.log 2>&1 &
grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' cf.log
```

**3. Things that bite:**
- **Buttons do nothing / the page never hydrates over the tunnel.** Next.js dev blocks scripts and HMR requested from another host unless that host is in `allowedDevOrigins`. `next.config.ts` already has `allowedDevOrigins: ["*.trycloudflare.com"]`. If you ever change that file, restart `npm run dev`; it doesn't hot-reload.
- **The URL changes every time** you restart `cloudflared`. Send the new one. Restarting the dev server alone keeps the tunnel and URL alive, though anyone mid-take loses their session, so check nobody is recording first (`npx tsx scripts/recent-takes.ts 1`).
- **It's your dev server.** It's slower than production on first load of each page (Turbopack compiles on demand), and every code change hot-reloads for the visitor too.
- **It spends real money.** The tunnel exposes `/api/judge`, `/api/stt-token` and the rest, which use the server keys in your `.env.local` (Anthropic, Deepgram, Supabase). Share the link only with people you trust, and stop the tunnel (Ctrl+C, or kill the `cloudflared` process) when you're done. Never post it publicly.
- **Quick tunnels are for testing only.** Cloudflare offers no uptime guarantee for them. The judge-facing link is always the Vercel site, never a tunnel.
- Takes recorded through the tunnel sync to the same Supabase as the live site, so they show up in `scripts/recent-takes.ts`. That's how we read real-session tick latency.

## 5. Where things stand (29 Nov 2026)

**Working:**
- Script → plan → part-by-part shoot with live ticks → verdicts → report.
- `/try`, `/sample`, take log, share proof page.

**Open, in priority order:**
1. **Live tick latency on real speech.**
   - From a real session through the tunnel on 28 Nov:
     - Exact and own-words ticks took 0.2–1 s.
     - AI-judged ticks took 2–8 s, median ~5 s.
     - A judge call itself has a median of ~1.4 s.
   - The cause was queued judge calls. Up to 2 calls in flight is now implemented on `neubrutal` but **not yet verified with a real mic**.
   - How to measure:
     - `npx tsx scripts/recent-takes.ts 3` prints recent real takes: what was heard, segments, median time to a tick and judge call times (from `coverage.timing`, which stores each tick's delay and how it ticked).
     - `docs/LIVE_LATENCY.md` has the research and the options already ruled out (Deepgram Flux has no Tamil; Sarvam needs a relay).
2. **Promote `neubrutal` to live** once checked on a phone. The owner decides when.
3. Part-mode gaps noted in DECISIONS:
   - no off-script nudges in part mode;
   - you can't pick a different kept take from the take log;
   - no editor export of takes per part.
4. Before-take light and sound thresholds are first guesses, not tuned on real rooms.
5. `fixtures/audio/` has no real recordings yet. The eval runs on simulated ASR transcripts (`docs/QUESTIONS.md` Q2).
6. `docs/DESIGN.md` is out of date (see §3).

**Known gotchas:**
- **Turbopack serves stale CSS** after you edit `globals.css` or add new arbitrary Tailwind classes. Stop the dev server, delete `.next`, and start it again.
- **The Anthropic account once ran out of credit**, and every AI call failed on the live site too. The record screen says so when it happens ("The AI check is offline…"). Topping up is the owner's job.
- **Deepgram occasionally detects the wrong language** for short utterances (we saw Arabic script once). The normaliser handles Tamil script; other scripts just won't match. That's safe, but it's a miss.
- **Number-word folding can eat real words** (the "chai" → 6 bug). Add a selftest case whenever you touch `normalize.ts`.

## 6. Ideas the owner has parked (ask before building)

From `README.md`'s roadmap:
- Script writing by talking it through with the AI.
- An agency/MCN dashboard across creators.
- Several brands in one video.
- Checking that the on-screen disclosure label is in the edited video.
- Premiere/Resolve marker export.

The owner prefers to be asked before new product ideas are built: describe the idea, then build once they agree.
