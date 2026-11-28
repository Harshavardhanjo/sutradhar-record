# Design: "cue card beside the viewfinder" (29 Nov 2026)

Process follows Anthropic's public `frontend-design` skill (github.com/anthropics/skills): ground the design in the subject, plan tokens, check the plan against generic AI defaults, build, then critique from screenshots.

**Subject:** a creator shooting a video from their own script. Their world is camera viewfinders (tally light, timecode, frame marks), cue cards (white index cards, red top rule, blue lines), screenplay pages (typewriter face), and pen marks on a script.

## Tokens
| Name | Hex | Use |
|---|---|---|
| Paper | `#f5f6f2` | page background for planning screens |
| Card | `#ffffff` | index cards, cue card, sheets |
| Ink | `#17181a` | text, primary buttons |
| Rule red / tally | `#d83a2c` | index-card top rule, REC tally, record buttons, missed / ruled-out lines |
| Ruled blue | `#cfdcef` | faint index-card lines |
| Ballpoint | `#2147c0` | ✓ said, links, info cues |
| Highlighter | `#ffe34d` | line being heard, brand-time cue, "Brand goes here" |

- **Type:**
  - Archivo is the interface face. Its width axis (~82–85%) gives the condensed titles and the timecode.
  - Courier Prime, the screenplay face, sets script lines and evidence quotes.

## Layout
- **Planning pages** (home, script, take log) are paper. Each script part is an index card with ruled lines.
- **The record screen is a viewfinder:** true black, corner frame marks, a REC/STBY tally and timecode. On laptops the white cue card sits beside it; on phones it sits over the top of the video.
- **Status marks:**
  - an empty ring = not said yet (not an error);
  - a ballpoint ✓ = said;
  - a highlighter = being heard;
  - a red left rule = say this next;
  - a red mark = missed or ruled out.

## Removed generic-AI tells
- the near-black background with a single bright accent;
- identical rounded cards with soft shadows (the take log is now one ruled sheet);
- ALL-CAPS eyebrow labels and "A · B · C" meta strings;
- "→" on buttons and links;
- emoji used as icons.

**Implementation:** `app/globals.css` remaps the Tailwind zinc, emerald, amber, red and sky scales per scope. `:root` and `.paper` give the paper theme; `.stage` gives the dark viewfinder.

## Name
The product is now **OnCue**. "Sutradhar" read as Hindi to the target users. The repo and the live URL keep `sutradhar-record`.
