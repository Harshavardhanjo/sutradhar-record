// N7: the labelled expected-result file saved next to each captured clip (fixtures/audio/<id>.json).
// Shared by the dev capture route and `npm run eval`. Numbers, item definitions and labels only:
// no transcript is stored, because the eval transcribes the audio again with Deepgram.
import { z } from "zod";
import { MAX_CLIP_MS } from "./capture";

export const CLIP_LABELS = ["said", "maybe", "missing", "forbidden", "said_or_maybe", "missing_or_maybe"] as const;

export const ClipFile = z.object({
  version: z.literal(1),
  id: z.string().regex(/^rc-[a-z0-9-]{6,60}$/),
  capturedAt: z.string().max(40),
  durationMs: z.number().min(0).max(MAX_CLIP_MS),
  sampleRate: z.literal(16_000),
  /** The STT language hint the take was recorded with (lib/stt/server.ts): ta-en, hi-en, en, ta. */
  language: z.string().max(10),
  consent: z.object({
    /** The speaker agreed to this clip being kept for testing. Required: no clip is saved without it. */
    speakerAgreed: z.literal(true),
    /** Who agreed: initials or an alias, never a full name. */
    speaker: z.string().min(1).max(40),
    /** The speaker also agreed to the clip being committed to git (it still has to be moved by hand). */
    commitOk: z.boolean(),
  }),
  items: z
    .array(
      z.looseObject({
        id: z.string().max(200),
        kind: z.string().max(50),
        textRequired: z.string().max(2000),
        matchMode: z.enum(["exact", "semantic", "forbidden"]),
        required: z.boolean(),
      }),
    )
    .min(1)
    .max(200),
  confusions: z.array(z.object({ heard: z.string().max(200), canonical: z.string().max(200) })).max(500),
  /** Human label per item. Items left out are not scored. */
  expected: z.record(z.string().max(200), z.enum(CLIP_LABELS)),
  /** What the app showed when the take ended, for reference only (never scored against). */
  appResult: z.record(z.string().max(200), z.string().max(20)),
  note: z.string().max(500).optional(),
});
export type ClipFile = z.infer<typeof ClipFile>;
