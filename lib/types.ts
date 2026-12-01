import type { UsageTally } from "./usage";
import { z } from "zod";
import type { MatchLang } from "./match/lang";

export const ITEM_KINDS = [
  "promo_code",
  "url",
  "brand_name",
  "product_name",
  "price_offer",
  "talking_point",
  "cta",
  "disclosure",
  "qualification",
  "forbidden_claim",
] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

export const EXACT_KINDS: ItemKind[] = ["promo_code", "url", "brand_name", "product_name", "price_offer"];
export const SEMANTIC_KINDS: ItemKind[] = ["talking_point", "cta", "disclosure", "qualification"];

export const Placement = z.object({
  rule: z.enum(["anywhere", "first_n_seconds", "before_item", "in_integration_beat"]),
  value: z.union([z.number(), z.string()]).optional(),
});

// SPEC §5.1, plus optional UI-only fields.
export const MustSayItem = z.object({
  id: z.string(),
  kind: z.enum(ITEM_KINDS),
  textRequired: z.string(),
  matchMode: z.enum(["exact", "semantic", "forbidden"]),
  spokenForms: z.array(z.string()),
  aliases: z.array(z.string()),
  placement: Placement.optional(),
  required: z.boolean(),
  sourceQuote: z.string(),
  /** Not spoken: tracked only in the export (e.g. ASCI on-screen label). */
  nonSpoken: z.boolean().optional(),
  /** Auto-suggested helper (ASCI), not from the brief itself. */
  helper: z.boolean().optional(),
  /** Pointer comes from the creator's own script (ticked locally by word overlap, no LLM wait). */
  fromScript: z.boolean().optional(),
  /** Script segment this pointer belongs to (script mode). */
  segmentId: z.string().optional(),
  /** Short HUD label (≤ 4 words). */
  short: z.string().optional(),
  /** The creator edited the prompter cue themselves: AI suggestions never overwrite it. */
  cueEdited: z.boolean().optional(),
  /** Clarifying question when the brief is vague. */
  question: z.string().optional(),
});
export type MustSayItem = z.infer<typeof MustSayItem>;

export const Beat = z.object({
  id: z.string(),
  title: z.string(),
  cue: z.string(),
  isIntegration: z.boolean().optional(),
  /** The creator's own script text for this segment (script mode). */
  text: z.string().optional(),
  /** Suggested opening line for this part (shoot prep; the creator can edit it). */
  opener: z.string().optional(),
  /** Target length of this part in seconds (shoot prep). */
  targetSec: z.number().optional(),
});
export type Beat = z.infer<typeof Beat>;

export type Word = { w: string; startMs: number; endMs: number; conf?: number };

export type TranscriptSegment = {
  id: string;
  /** Display/matching text: Indic scripts transliterated to Latin (Tamil is never shown in Tamil script). */
  text: string;
  /** Exactly as the STT provider returned it, when it differs from `text`. */
  rawText?: string;
  startMs: number;
  endMs: number;
  words?: Word[];
  confidence?: number;
  lang?: string;
  isFinal: boolean;
};

/** ✓ said · ? maybe · ✗ not said · ⚠ forbidden said */
export type ItemStatus = "said" | "maybe" | "missing" | "forbidden";

export type ItemCoverage = {
  itemId: string;
  status: ItemStatus;
  /** Exact substring of the transcript (whitespace-normalised). */
  evidenceQuote?: string;
  /** What was heard, for ? states ("Heard 'nimbu thirty'"). */
  heard?: string;
  reason?: string;
  startMs?: number;
  endMs?: number;
  confidence?: number | "high" | "medium";
  source?: "exact" | "live_judge" | "final_pass" | "user" | "pickup" | "script_match" | "provisional";
};

export type Coverage = Record<string, ItemCoverage>;

/**
 * Live latency and cost, for debugging real sessions and for /ops (N6). Numbers and item ids only.
 * ticks: words spoken → ✓ on screen, in ms, and how the line ticked (`via` = an ItemCoverage source).
 * Final-pass ticks are measured from the end of the words to the moment the full-take check answered.
 */
export type TakeTiming = {
  ticks: { itemId: string; ms: number; via: string }[];
  judgeMs: number[];
  /** Each live check: take time of the last word it saw, its ms, and the ids it called high / medium. */
  judgeLog?: { atMs: number; ms: number; high: string[]; medium: string[] }[];
  judgeUsage?: UsageTally;
  finalUsage?: UsageTally;
  finalMs?: number;
};

export type Take = {
  id: string;
  projectId: string;
  idx: number;
  parentTakeId?: string | null;
  startedAt: string;
  endedAt?: string;
  durationMs?: number;
  segments: TranscriptSegment[];
  coverage: Coverage;
  brandSpan?: { startMs: number; endMs: number } | null;
  /** IndexedDB key for the local video/audio blob. */
  hasVideo?: boolean;
  hasAudio?: boolean;
  markedDoneAnyway?: boolean;
  sttProvider?: string;
  offsetMs?: number;
  /** Segment switches. via: auto (speech), complete (all points said), manual (key/tap), hint (point ticked). */
  beatEvents?: { beatId: string; atMs: number; via?: "auto" | "complete" | "manual" | "hint" }[];
  /** Live latency, for debugging real sessions. */
  timing?: TakeTiming;
  finalPassDone?: boolean;
  /** Part-by-part shooting: the part (segment) this take is of. Absent = the whole video in one take. */
  partId?: string;
  /** The take the creator keeps for its part (one per part). */
  keep?: boolean;
  /** Written for the /try demo, not recorded on this device: the parts the judge doesn't shoot (lib/money.ts). */
  preShot?: boolean;
};

export type Project = {
  id: string;
  title: string;
  createdAt: string;
  brief?: { rawText: string; source: "paste" | "upload" | "voice" };
  /** "script": creator's own script split into segments with pointers. */
  mode?: "script" | "brief";
  script?: { rawText: string; source: "paste" | "voice" };
  items: MustSayItem[];
  confirmed?: boolean;
  questions?: string[];
  beats: Beat[];
  idea?: string;
  integrationDraft?: string;
  takes: Take[];
  confusions: { heard: string; canonical: string; taught?: boolean }[];
  /** N1: the creator's language pack (en English · ta Tanglish · hi Hinglish). Absent = Tanglish (projects saved before N1). */
  language?: MatchLang;
  shareSlug?: string;
  isDemo?: boolean;
};
