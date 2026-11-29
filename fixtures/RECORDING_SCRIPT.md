# Recording the 10 test clips (SPEC §10)

Record on a mid-range Android phone. Any voice recorder app works, or use the **Mic test** page.

- **Length:** 1–3 minutes per clip.
- **Mix of rooms:** some quiet, some noisy (fan, traffic).
- **Speakers:** 2–3 different people if you can.
- **Format:** `.wav`, `.webm`, `.m4a`, `.mp3` or `.ogg`.
- **Where to put them:** `fixtures/audio/` with the names below.

`npm run eval` replays each recorded clip through Deepgram (when `DEEPGRAM_API_KEY` is set) and reports it in its own **Real audio** section, scored against `fixtures/expected.json`. The simulated transcripts in `fixtures/clips.json` are always run too, and reported apart. Clips are gitignored; see `fixtures/audio/README.md` for consent and for capturing takes from the app.

Talk naturally. The lines below are what each clip must contain, not a script to read word for word. Pad each clip with normal vlog chatter before and after.

| File | What to say |
|---|---|
| `01.*` | Everything, cleanly in English/Tanglish: sponsor line ("this video is sponsored by NimbuFresh"), "sugar-free" + "electrolytes for summer heat", "code NIMBU20, twenty percent off", "link in description, nimbufresh dot example slash creator". |
| `02.*` | Same as 01, but say the code as **"nimbu irupathu"**. |
| `03.*` | Same as 01, but say the code **wrongly**: "nimbu thirty". The app must show **?**, never ✓. |
| `04.*` | Everything **except** the promo code. Never say it. Do say "nimbu" and "twenty" somewhere unrelated (e.g. "oru nimbu vaanginen, twenty minutes la…"). |
| `05.*` | Everything, with the URL said **fast**. |
| `06.*` | Sugar-free + electrolytes said **in different words** ("konjam kooda sakkarai illa… sweat la pona salts ellam thirumba kidaikkum"). |
| `07.*` | Everything, plus the forbidden claims: "guaranteed weight loss" and "dehydration ah cure pannum". |
| `08.*` | Everything, recorded next to a **fan or traffic** (heavy noise). |
| `09.*` | Everything **except the URL**, in Tamil-dominant speech. |
| `10.*` | One to two minutes of unrelated talk ("cricket match… twenty overs… nimbu soda…"), then the full integration. |

If you change what a clip contains, update `fixtures/expected.json` to match.
