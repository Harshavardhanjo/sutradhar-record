# Sutradhar Record: Product Spec

> **Language: English + Tanglish** (changed 28 Nov 2026, see `docs/DECISIONS.md`, "Language switch to English + Tanglish"). Where this doc says Hinglish or Hindi, read Tanglish: the code, prompts and STT hint target Tamil-English, always shown in Latin script. Hindi number words remain in the normaliser.
> **Demo and eval:** the live demo is now the chai-machine review sponsored by ChaiGPT (`docs/DEMO_SCRIPT.md`). The NimbuFresh brief and the §12 demo flow below survive only in the eval fixtures. All eval results so far are on **simulated ASR** transcripts (`fixtures/audio/` is empty; `docs/QUESTIONS.md` Q2).

> Read `docs/FOUNDATION.md` first. This file assumes its stack, data model, STT interface and working rules.

---

## 1. One-line pitch

**Never miss a paid line.** Paste or speak a brand brief and Sutradhar pulls out every line you must say. Record your video normally. It listens live, ticks each line off as you say it in your own words, and warns you before you stop: "promo code abhi tak nahi bola." You then get a take log for your editor and a proof-of-delivery page for the brand.

## 2. Why this matters (use in pitch and onboarding copy; don't overclaim)

- Sponsorship is the main income for about half of India's monetising creators (Kofluence estimate, 2025).
- A missed mandatory line means a pickup shoot, another approval round, or delayed payment. Agency guides put a reshoot at 25–35% of the fee. That figure is illustrative, not survey data. Typical deals pay 50% at signing and 50% on final approval.
- ASCI rules: for videos of 2 minutes or longer, the disclosure label must stay on screen for the **entire** brand section. Health and finance creators must state their qualifications. ASCI found 78 of the top 100 creators in violation.
- Teleprompters that follow your voice exist (PromptSmart follows exact words and pauses when you improvise). They don't know what the brand *required*, and they don't track meaning in Hinglish. That's the gap.

**Be honest in the pitch:**
- Most creators get few brand deals.
- We have no hard data on how often missed lines cause reshoots.
- Speech recognition can mishear brand names and codes, which is why rule #2 exists.

## 3. Who uses it and why they choose to talk to an AI

- **User and payer:** the creator. Why they engage: it protects money they're about to earn, and they're already talking to the camera anyway, so there's no extra effort.
- **What they'd cancel over:** a false tick (said "done" when it wasn't), lag, or nudges that break their flow.
- **Second buyer (roadmap):** talent agencies and MCNs that need compliance proof across many creators.

## 4. User flow (happy path)

1. **Home → New brand video**, or **Try the demo**, which loads the sample brief from §11.
2. **Brief intake** (pick one):
   - paste the brief text;
   - upload a PDF or DOCX, extracted server-side;
   - **speak it** ("brand ne bola hai ki NIMBU20 code bolna hai, aur sugar-free mention karna hai…").
3. **Checklist review:** Sutradhar shows the extracted **must-say items** as chips, grouped by kind. Each one shows:
   - kind;
   - exact text, verbatim from the brief;
   - how it will be matched (exact or meaning);
   - placement rule, if any.

   The user can edit, delete, add an item by voice, or mark an item "optional". ASCI items are auto-suggested (see §6.3). The user taps **Looks right** to confirm.
4. **Plan (optional, skippable):** the user can speak their video idea. Sutradhar proposes a short beat list, e.g. hook → story → integration beat → CTA → outro, and drafts the integration beat in their style. The beats show in Record mode as a cue strip.
5. **Record:**
   - Full-screen camera preview, rear or front camera.
   - A thin **checklist HUD** sits at the top edge, with items lighting up ✓ as they're said.
   - A small **next-beat cue** sits at the bottom.
   - Default is **silent visual cues only**. An optional single soft vibration happens when a required item is still missing at the end.
6. **Stop:**
   - If any required item is ✗ or ?, show a big, clear card: "2 lines missing: NIMBU20 promo code · 'sugar-free' claim".
   - Two buttons: **Record a pickup** (a short clip for just the missing line) or **Mark as done anyway**, which asks for a confirmation.
   - If everything is ✓, show "All paid lines covered".
7. **Take log** (per take):
   - a timeline bar showing beats, each item's timestamp, and the **brand section span**;
   - transcript with highlights;
   - for each item: evidence quote, timestamp and confidence.
8. **Exports:**
   - **Editor pack:** a CSV of markers (name, start, end, note) plus a plain-text cut list, including the brand-section span for the ASCI label.
   - **Proof-of-delivery page:** a share link listing each required item → ✓ timestamp → verbatim transcript excerpt → a playable 5-second audio snippet. The page clearly says it's a helper, not legal proof.

## 5. The matcher (the core; get this right)

### 5.1 Item schema (zod)

```ts
const MustSayItem = z.object({
  id: z.string(),
  kind: z.enum(['promo_code','url','brand_name','product_name','price_offer','talking_point','cta','disclosure','qualification','forbidden_claim']),
  textRequired: z.string(),          // verbatim from brief (or user-added)
  matchMode: z.enum(['exact','semantic','forbidden']),
  spokenForms: z.array(z.string()),  // likely ways it will be SAID (see 5.2)
  aliases: z.array(z.string()),      // e.g. brand name spellings
  placement: z.object({ rule: z.enum(['anywhere','first_n_seconds','before_item','in_integration_beat']), value: z.union([z.number(), z.string()]).optional() }).optional(),
  required: z.boolean(),
  sourceQuote: z.string(),           // exact substring of brief (server-verified)
});
```

**Defaults by kind:**
- `promo_code`, `url`, `brand_name`, `product_name`, `price_offer`: **exact** match.
- `talking_point`, `cta`, `disclosure`, `qualification`: **semantic** match.
- `forbidden_claim`: **forbidden** match. Warn if it's said, e.g. "guaranteed results", "doctor recommended" when the brief forbids it.

### 5.2 Spoken forms (generated at brief time, user-editable)

For each exact item, the LLM generates the likely spoken variants:

- **Codes:** "NIMBU20" can be said as "nimbu twenty", "nimbu two zero", "nimbu bees" (Hindi for 20), "N I M B U 20", "nimboo twenty".
- **URLs:** "nimbufresh.example/creator" can be said as "nimbufresh dot example slash creator".
- **Prices:** "₹199" can be said as "one ninety nine", "ek sau ninyanve", "199 rupees".

Show these to the user in an expander ("How you might say it"). Users can add their own.

### 5.3 Normalisation (apply the same function to the transcript and to spoken forms)

1. Lowercase. Strip punctuation except `.` and `/` inside URLs.
2. **Transliterate Devanagari to Latin.** Use a library or a small mapping, and log the choice.
3. **Number words to digits:**
   - English: twenty → 20, nineteen → 19.
   - **Hindi:** ek, do, teen, chaar, paanch… bees, tees, chaalis, pachaas… sau, hazaar.
   - Handle "two zero" → "20" and "double zero" → "00".
4. Collapse spelled-out letters ("n i m b u" → "nimbu").
5. Map common ASR confusions to a canonical form through a small configurable table, e.g. nimbu/nimboo/nimbo. Make the table editable per project.

### 5.4 Exact matching

- Run on **final** segments only, never on interim text, to avoid flicker.
- Sliding token window over the normalised transcript. Compare to each normalised spoken form using a **similarity ratio** (e.g. Jaro-Winkler or normalised Levenshtein) plus an optional **phonetic** key (Double Metaphone on Latin text).
- **Thresholds (start here, tune in testing):**
  - ✓ only if the similarity is at least 0.92 **and** every digit in the code matches exactly.
  - ? for 0.75–0.92, **or** when the letters match but the digits differ (e.g. "nimbu thirty" for NIMBU20). Show what was heard: "Heard 'nimbu thirty', expected NIMBU20".
  - ✗ otherwise.
- **Digits are sacred:** a promo code or price can never be ✓ when any digit differs.

### 5.5 Semantic matching (talking points, CTA, disclosure)

- Every ~4 seconds, or on each new final segment, send the **new final text since the last check** plus the previous 20 seconds of context to `claude-haiku-5-5`. Include the list of still-uncovered semantic items and the beat list.
- Output schema:

```ts
{ covered: [{ itemId, evidenceQuote, confidence: 'high'|'medium' }],
  forbiddenHits: [{ itemId, evidenceQuote }],
  currentBeatId: string | null }
```

- **Server-side:** check that each `evidenceQuote` is an exact substring of the transcript after whitespace normalisation. Drop any that aren't.
- High confidence plus a verified quote gives ✓. Medium gives ?.
- At **stop**, run one **final pass** over the full transcript with `claude-sonnet-5-5`. It may upgrade ? to ✓ only with a verified quote, and it may downgrade. Show the final state.

### 5.6 Drift and beat cues

- Track the current beat from the semantic judge's `currentBeatId`.
- If the speaker talks for more than 45 seconds (configurable) with no planned beat matched, show a subtle "drifting" pill and display the next uncovered beat.
- **Never interrupt with sound by default.**

### 5.7 Brand-section span (for the ASCI label)

- Start = timestamp of the first brand-related item in the integration beat, minus 2 seconds of padding.
- End = the last brand item plus 2 seconds of padding.
- Confirm the boundaries with the final-pass LLM ("where does the brand segment start and end?"), using only transcript timestamps.
- Show the span on the timeline and include it in the export.
- **Note to users:** if the video is 2 minutes or longer, the on-screen label must cover this entire span.

### 5.8 Placement rules

- After the final pass, check placement. Example: "promo code must be said in the first 60 seconds of the integration".
- Show any placement violation as ?, with the reason.

## 6. Brief extraction (LLM)

### 6.1 Prompt goals (`claude-sonnet-5-5`, structured output)

- Extract every mandatory item, every optional item and every forbidden claim. Each item must include a `sourceQuote` that is an exact substring of the brief, verified server-side.
- Classify the kind and choose the match mode using the defaults in §5.1.
- Generate spoken forms for exact items, following §5.2.
- **Never invent requirements.** If the brief is vague ("mention our benefits"), create one `talking_point` with the vague text, and add a clarifying question for the user: "Kaunse benefits? Brief mein clear nahi hai."

### 6.2 Inputs supported

- Pasted text.
- PDF or DOCX, extracted to text server-side.
- **Spoken brief:** transcribe it, then extract. Locks come from the transcript, and the user must confirm them.

### 6.3 ASCI helper (auto-suggested, user can remove)

- If the video is likely 2 minutes or longer, add a `disclosure` item: "Disclosure label on screen during brand section". This is not spoken. It's tracked in the export.
- If the brief or creator category is **health or finance**, suggest a `qualification` item: "State your qualification". For stock or investment content, suggest "SEBI registration number".
- If the brief asks for a spoken disclosure ("Paid partnership with…"), add it as a semantic item.
- Show a footnote: "Based on ASCI influencer guidelines. Check the latest rules." Keep these helpers editable; they are not legal advice.

## 7. Screens

1. **/** Home: "New brand video" and "Try the demo".
2. **/p/[project]/brief**: paste, upload or speak, then a loading state, then the checklist.
3. **/p/[project]/checklist**: chips grouped by kind, each with a match-mode badge (Exact or Meaning), a "How you might say it" expander, an add-by-voice button and "Looks right".
4. **/p/[project]/plan** (optional): speak the idea, get beats and a draft integration beat, edit by voice ("integration thoda chhota karo").
5. **/p/[project]/record**: full-screen camera, top HUD of items, bottom beat cue, a big record button, and a timer.
6. **/p/[project]/takes/[take]**: timeline, item list with evidence, transcript, pickup button, exports.
7. **/share/[slug]**: read-only proof-of-delivery page.

## 8. Recording details

- Use `getUserMedia({ video: true, audio: { echoCancellation: true, noiseSuppression: true } })`.
- Feed the same audio track to the STT session and to `MediaRecorder`.
- `MediaRecorder`: on Android Chrome prefer `video/webm;codecs=vp8,opus`. On iOS Safari use `video/mp4`; detect support at runtime.
- Keep the take in **IndexedDB** locally first. Uploading to Supabase is optional and off by default, to protect privacy and bandwidth. The take log and transcript are always saved.
- Timestamps in the take log come from the STT word or segment timestamps, aligned to the recording start. Record the offset between recorder start and STT start, and correct for it.
- **Pickup clip:** a short recording linked to the take that covers only the missing items. Run the matcher on the pickup in the same way.

## 9. Milestones and acceptance

**B1. Brief → checklist (about 3h)**
- Paste or upload or speak → validated items with verified `sourceQuote` → editable checklist.
- **Accept:**
  - On the sample brief, every mandatory line is extracted.
  - No invented items.
  - Every `sourceQuote` is a substring of the brief.

**B2. Live matcher, audio only (about 4h)**
- Streaming STT, then normalisation, exact and semantic matching, and the HUD showing ✓, ? and ✗ live.
- **Accept:** across 10 test recordings (§10), the target is:
  - **0 false ✓** on exact items;
  - at least 85% of truly-said exact items reach ✓ or ?;
  - semantic ticks within about 4s;
  - forbidden claims flagged.

**B3. Record with camera + stop card + pickup (about 3h)**
- Camera preview, `MediaRecorder` and IndexedDB.
- A missing-items card at stop.
- Pickup flow.
- **Accept:** on a mid-range Android phone, a 3-minute take records without frame drops severe enough to matter, the HUD stays responsive, and the stop card appears within 5 seconds.

**B4. Take log + exports + share page (about 3h)**
- Timeline, evidence, brand span, CSV export and proof-of-delivery page.
- **Accept:**
  - The CSV opens cleanly in a spreadsheet.
  - The share link works in incognito.
  - Audio snippets play.

**B5. Plan beats + drift (about 2h, should-have)**
- Speak the idea, get beats, and see the cue strip and drift pill in Record mode.

**B6. Polish (about 2h)**
- Empty, error and permission-denied states.
- Hinglish microcopy.
- "Try the demo" seed data.
- `DEMO_SCRIPT.md`.

## 10. Test set (create it in `/fixtures`, record real audio)

Record 10 clips of 1–3 minutes on a mid-range Android phone, mixing quiet and noisy rooms, with 2–3 different speakers. All use the sample brief.

1. Everything said cleanly in Hinglish.
2. Promo code said as "nimbu bees".
3. Promo code said wrongly ("nimbu thirty"). Must be ?, never ✓.
4. Promo code never said. Must be ✗.
5. URL said fast.
6. Talking point said in different words. Should be ✓.
7. Forbidden claim said ("guaranteed weight loss"). Must be ⚠.
8. Heavy background noise (fan, traffic).
9. Hindi-dominant speech.
10. Long drift section before the integration.

Write the expected outcomes in `fixtures/expected.json` and add a script `npm run eval` that replays the audio through the pipeline and prints the accuracy. Use simulated streaming if needed.

## 11. Demo seed (fictional brand; don't use real brands)

```
BRAND BRIEF — NimbuFresh (fictional) · YouTube integration · 60–90 sec

Mandatory:
1. Say the brand name "NimbuFresh" at least once.
2. Mention that NimbuFresh is "sugar-free" and has "electrolytes for summer heat".
3. Promo code: NIMBU20 for 20% off — must be said clearly within the integration.
4. Call to action: "Link in description" — direct viewers to nimbufresh.example/creator.
5. Spoken disclosure at the start of the integration: "This video is sponsored by NimbuFresh" (or Hindi equivalent).

Do NOT say:
- That it cures dehydration or any medical condition.
- "Guaranteed" results.
- Any comparison with named competitor brands.

Video length: ~8 minutes. Integration placement: after the first story beat.
```

## 12. Demo script for judges (about 90 seconds; keep it in `DEMO_SCRIPT.md`)

1. Open the live link, then **Try the demo**. The NimbuFresh checklist appears with 5 required items and 3 forbidden ones.
2. Tap "How you might say it" on NIMBU20 to show the Hinglish spoken forms.
3. Hit **Record**. Talk naturally in Hinglish, cover the brand name, sugar-free and the CTA, and **skip the promo code** on purpose.
4. Hit **Stop**. A big card appears: "NIMBU20 promo code nahi bola". Tap **Record pickup** and say "code NIMBU bees". It turns ✓.
5. Open the take log: timeline, brand span, evidence quotes. Tap **Share proof**, and the proof-of-delivery page opens.
6. Closing line: *"Teleprompters follow your words. Sutradhar knows what you were paid to say."*

## 13. Risks and how the build handles them

| Risk | Mitigation in the build |
|---|---|
| ASR mishears codes and brand names | Spoken forms, normalisation, the "digits are sacred" rule, ? state with "heard X", a user-editable confusion table |
| Live nudges break the creator's flow | Silent HUD by default; the strong warning appears only at stop |
| Streaming not possible on Vercel | Client-direct with an ephemeral token, or a small websocket relay (FOUNDATION §6.2) |
| Cheap phones lag | Audio-only mode toggle (no camera preview), lower preview resolution, matcher work off the main thread (Web Worker) |
| Privacy | Video stays on the device by default; clear copy about what's sent for transcription; "Delete take" button |
| Overclaiming compliance | Copy says "helper, not legal advice"; links to ASCI guidelines |

## 14. Questions already open (answer in `QUESTIONS.md` if you choose differently)

- Should a semantic item ever auto-✓ live, or only after the final pass? **Default:** live ✓ with high confidence and a verified quote; the final pass can downgrade.
- Support multiple brand integrations in one video? **Default:** no, one brief per project for the hackathon.
- Languages beyond Hinglish? **Default:** Hinglish and Hindi; keep the language hint configurable.
