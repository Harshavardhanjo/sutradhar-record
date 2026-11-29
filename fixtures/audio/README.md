# Real-audio test clips (N7)

`npm run eval` replays every clip here through Deepgram (nova-3, pre-recorded API) and the same matcher the
app uses, and prints the results in their own **Real audio** section, apart from the simulated
(hand-typed) transcripts. With no clips it prints `0 real-audio clips`.

## Consent first
Only record people who agreed. Everything in this folder is gitignored. A clip goes into git only if the
speaker said yes to that as well: then move both files into `consented/` by hand and commit them.

## Two kinds of clip
1. **Captured takes** (`rc-<time>-<id>.wav` + `.json`). In `npm run dev`, open the record page with
   `?capture=1` (for example `/p/<project>/record?capture=1`), shoot a take, and use the "Dev: save this
   take" panel. It saves the 16 kHz mono PCM the live session streamed to Deepgram, plus a JSON file with
   the checklist, the speaker's consent, and **your** label for each line (what was really said, not what
   the app showed). Lines you leave "not scored" are not counted. The panel and its save route do not
   exist in a production build.
2. **The SPEC §10 clips** (`01.wav` … `10.wav`, also `.webm .m4a .mp3 .ogg`), recorded from
   `fixtures/RECORDING_SCRIPT.md`. They are scored against `fixtures/expected.json`.

## Labels
`said`, `maybe`, `missing`, `forbidden`, plus `said_or_maybe` and `missing_or_maybe` when either is fine.
A ✓ on a line labelled anything other than `said` / `said_or_maybe` is a **false ✓** and fails the eval,
the same as on simulated clips.
