// Server-side LLM services with verbatim verification. Used by API routes and eval.
import { nanoid } from "nanoid";
import type { Beat, ItemCoverage, MustSayItem } from "../types";
import { EXACT_KINDS } from "../types";
import type { JudgeRequest, JudgeResponse } from "../match/engine";
import { isVerbatim } from "../match/transcript";
import { normalizeText } from "../match/normalize";
import type { MatchLang } from "../match/lang";
import { MODEL_FAST, MODEL_SMART, structured } from "./client";
import type { CallCtx } from "../budget";
import { fastJudge, fastJudgeProvider } from "./fastJudge";
import type { z } from "zod";
import {
  BriefOut,
  briefSystem,
  briefUser,
  FinalOut,
  finalSystem,
  finalUser,
  JudgeOut,
  judgeSystem,
  judgeUser,
  PlanOut,
  planSystem,
  planUser,
  ScriptOut,
  PrepOut,
  prepSystem,
  prepUser,
  scriptSystem,
  scriptUser,
} from "./prompts";

const digits = (s: string, lang?: MatchLang) => normalizeText(s, [], lang).map((t) => t.t).filter((t) => /^\d+$/.test(t)).join("");

export type ExtractResult = { title: string; items: MustSayItem[]; questions: string[]; dropped: number; ms: number };

export async function extractBrief(brief: string, ctx?: CallCtx, lang?: MatchLang): Promise<ExtractResult> {
  const t0 = Date.now();
  const out = await structured({
    model: MODEL_SMART,
    system: briefSystem,
    user: briefUser(brief, lang),
    schema: BriefOut,
    maxTokens: 3000, // cost review F1: was 8000; a long brief yields ~15 items ≈ 2.3k tokens (estimated)
    effort: "low",
    label: "brief",
    timeoutMs: ctx?.timeoutMs ?? 45_000,
    maxRetries: ctx?.maxRetries,
    ctx,
  });
  let dropped = 0;
  const items: MustSayItem[] = [];
  for (const it of out.items) {
    // Verbatim check: drop items whose sourceQuote is not in the brief.
    if (!isVerbatim(it.sourceQuote, brief)) {
      dropped++;
      continue;
    }
    const matchMode = it.kind === "forbidden_claim" ? "forbidden" : EXACT_KINDS.includes(it.kind) ? "exact" : "semantic";
    let spokenForms = it.spokenForms.filter((s) => s.trim());
    if (matchMode === "exact") {
      // N1: read each form in the creator's own pack, so a form whose digits that pack can't read is dropped
      const d = digits(it.textRequired, lang);
      if (d) spokenForms = spokenForms.filter((s) => digits(s, lang) === d);
    }
    const placementValue = it.placementValue ?? undefined;
    items.push({
      id: nanoid(8),
      kind: it.kind,
      textRequired: it.textRequired.trim(),
      short: it.shortLabel?.trim().slice(0, 40) || undefined,
      matchMode,
      spokenForms,
      aliases: it.aliases,
      placement:
        it.placementRule === "anywhere"
          ? undefined
          : { rule: it.placementRule, value: placementValue && /^\d+$/.test(placementValue) ? Number(placementValue) : placementValue },
      required: matchMode === "forbidden" ? false : it.required,
      sourceQuote: it.sourceQuote,
      question: it.question ?? undefined,
    });
  }
  items.push(...asciHelpers(brief, out, items));
  return { title: out.title, items, questions: out.questions, dropped, ms: Date.now() - t0 };
}

/** SPEC §6.3 ASCI helpers: auto-suggested, removable, "helper, not legal advice". */
function asciHelpers(brief: string, out: BriefOut, items: MustSayItem[]): MustSayItem[] {
  const helpers: MustSayItem[] = [];
  const quoteFor = (re: RegExp) => brief.match(re)?.[0];
  const long = (out.videoLengthMinutes ?? 0) >= 2 || /(\d+)\s*(min|minute)/i.test(brief);
  if (long) {
    helpers.push({
      id: nanoid(8),
      kind: "disclosure",
      textRequired: "Disclosure label on screen during brand section",
      matchMode: "semantic",
      spokenForms: [],
      aliases: [],
      required: true,
      nonSpoken: true,
      helper: true,
      sourceQuote: quoteFor(/[^\n]*\d+\s*(min|minute)[^\n.]*/i) ?? "",
    });
  }
  if (out.category === "health" || out.category === "finance" || out.category === "investing") {
    helpers.push({
      id: nanoid(8),
      kind: "qualification",
      textRequired: out.category === "investing" ? "State your SEBI registration number" : "State your qualification",
      // Semantic for both: an exact item would look for this literal sentence and could never tick (issues L4).
      matchMode: "semantic",
      spokenForms: [],
      aliases: [],
      required: true,
      helper: true,
      sourceQuote: "",
    });
  }
  if (!out.asksSpokenDisclosure && !items.some((i) => i.kind === "disclosure")) {
    helpers.push({
      id: nanoid(8),
      kind: "disclosure",
      textRequired: "Say it's a paid partnership (e.g. \"This video is sponsored by …\")",
      matchMode: "semantic",
      spokenForms: [],
      aliases: [],
      required: false,
      helper: true,
      sourceQuote: "",
    });
  }
  return helpers;
}

export async function judgeLive(
  req: JudgeRequest,
  opts: { provider?: "claude" | "fast" } = {},
  ctx?: CallCtx,
): Promise<JudgeResponse & { provider: string }> {
  const t0 = Date.now();
  const fast = opts.provider === "claude" ? null : fastJudgeProvider();
  let out: z.infer<typeof JudgeOut> | null = null;
  let used = "claude-haiku-5-5";
  if (fast) {
    try {
      out = await fastJudge(fast, judgeSystem, judgeUser(req), Math.min(3000, ctx?.timeoutMs ?? 3000), ctx);
      used = `${fast.id}/${fast.model}`;
    } catch (e) {
      console.warn(`[judge] ${fast.id} failed, falling back to Claude:`, (e as Error).message);
    }
  }
  out ??= await structured({
    model: MODEL_FAST,
    system: judgeSystem,
    user: judgeUser(req),
    schema: JudgeOut,
    maxTokens: 1200,
    effort: "low",
    noThinking: true, // measured: p50 3.3 s → 1.7 s, accuracy held (scripts/judge-latency.ts)
    label: "judge",
    // Cost review F11: the browser drops a judge answer after ~4 s, so don't pay for one that's later,
    // and never retry (a retried live answer always arrives too late).
    timeoutMs: ctx?.timeoutMs ?? 8000,
    maxRetries: 0,
    // Cost review F7: judgeSystem + the output schema are identical on every call of every take.
    cacheSystem: true,
    ctx,
  });
  const ids = new Set(req.items.map((i) => i.id));
  return {
    covered: out.covered.filter((c) => ids.has(c.itemId) && isVerbatim(c.evidenceQuote, req.transcript)),
    forbiddenHits: out.forbiddenHits.filter((f) => ids.has(f.itemId) && isVerbatim(f.evidenceQuote, req.transcript)),
    currentBeatId: out.currentBeatId,
    nextItemId: out.nextItemId && ids.has(out.nextItemId) ? out.nextItemId : null,
    ms: Date.now() - t0,
    provider: used,
  };
}

export async function finalPass(
  opts: {
    items: MustSayItem[];
    live: Record<string, string>;
    transcript: string;
  },
  ctx?: CallCtx,
): Promise<{ results: ItemCoverage[]; brandSegment: { startQuote: string; endQuote: string } | null; ms: number }> {
  const t0 = Date.now();
  const spoken = opts.items.filter((i) => i.matchMode !== "exact" && !i.nonSpoken);
  if (!spoken.length || !opts.transcript.trim()) return { results: [], brandSegment: null, ms: 0 };
  // Cost review F10: YOUR SCRIPT items already ticked live are never downgraded (finalSystem), so don't pay
  // Sonnet to re-check them. BRAND items ticked live are still sent: the prompt is strict on them and can turn a
  // wrong Haiku ✓ into ? (review F1), and markUnconfirmed treats a finished pass as having checked them.
  // The call still runs with an empty checklist when everything is skipped, for brandSegment.
  const own = (i: MustSayItem) => i.fromScript ?? /^s\d+-/.test(i.id);
  const sem = spoken.filter((i) => opts.live[i.id] !== "said" || !own(i));
  const out = await structured({
    model: MODEL_SMART,
    system: finalSystem,
    user: finalUser({
      items: sem.map((i) => ({ id: i.id, kind: i.kind, textRequired: i.textRequired, matchMode: i.matchMode, live: opts.live[i.id], own: own(i), topic: own(i) ? i.short : undefined })),
      transcript: opts.transcript,
    }),
    schema: FinalOut,
    // Cost review F1: was a flat 4000. ~45 output tokens per item + brand segment + low-effort thinking (estimated).
    maxTokens: Math.min(3000, 1000 + 50 * sem.length),
    effort: "low",
    label: "final",
    timeoutMs: ctx?.timeoutMs ?? 20_000,
    maxRetries: ctx?.maxRetries,
    ctx,
  });
  const ids = new Map(sem.map((i) => [i.id, i]));
  const results: ItemCoverage[] = [];
  for (const r of out.items) {
    const item = ids.get(r.itemId);
    if (!item) continue;
    let status = r.status;
    if (item.matchMode === "forbidden" && status !== "forbidden") status = "missing";
    if (item.matchMode !== "forbidden" && status === "forbidden") status = "missing";
    const quote = r.evidenceQuote ?? undefined;
    if (status !== "missing" && !isVerbatim(quote, opts.transcript)) {
      // Unverified claim: never upgrade on it. Keep as "maybe" only if live already had something.
      continue;
    }
    results.push({
      itemId: r.itemId,
      status,
      evidenceQuote: status === "missing" ? undefined : quote,
      heard: status === "maybe" ? quote : undefined,
      reason: r.reason ?? undefined,
      source: "final_pass",
    });
  }
  const bs = out.brandSegment;
  const brandSegment = bs && isVerbatim(bs.startQuote, opts.transcript) && isVerbatim(bs.endQuote, opts.transcript) ? bs : null;
  return { results, brandSegment, ms: Date.now() - t0 };
}

export async function planBeats(
  opts: {
    idea: string;
    items: MustSayItem[];
    placement?: string;
    previous?: { beats: Pick<Beat, "title" | "cue">[]; integrationDraft?: string };
    instruction?: string;
  },
  ctx?: CallCtx,
): Promise<{ beats: Beat[]; integrationDraft: string }> {
  const out = await structured({
    model: MODEL_SMART,
    system: planSystem,
    user: planUser({
      idea: opts.idea,
      items: opts.items.filter((i) => !i.nonSpoken),
      placement: opts.placement,
      previous: opts.previous
        ? `${opts.previous.beats.map((b) => `${b.title}: ${b.cue}`).join("\n")}\nIntegration draft: ${opts.previous.integrationDraft ?? ""}`
        : undefined,
      instruction: opts.instruction,
    }),
    schema: PlanOut,
    maxTokens: 2000, // issues L7: 4–6 short beats + a 20–40 s draft; was 3000
    effort: "low",
    label: "plan",
    timeoutMs: ctx?.timeoutMs ?? 30_000,
    maxRetries: ctx?.maxRetries,
    ctx,
  });
  return {
    beats: out.beats.map((b, i) => ({ id: `b${i + 1}`, title: b.title, cue: b.cue, isIntegration: b.isIntegration })),
    integrationDraft: out.integrationDraft,
  };
}

export async function scriptPointers(segs: { id: string; title: string; text: string }[], ctx?: CallCtx): Promise<MustSayItem[]> {
  const out = await structured({
    model: MODEL_SMART,
    system: scriptSystem,
    user: scriptUser(segs),
    schema: ScriptOut,
    maxTokens: 4000,
    effort: "low",
    label: "script",
    timeoutMs: ctx?.timeoutMs ?? 40_000,
    maxRetries: ctx?.maxRetries,
    ctx,
  });
  const items: MustSayItem[] = [];
  for (const s of out.segments) {
    const seg = segs.find((x) => x.id === s.segmentId);
    if (!seg) continue;
    s.pointers.forEach((p, k) => {
      // verbatim rule: the pointer must come from this segment's own text
      if (!isVerbatim(p.sourceQuote, seg.text)) return;
      items.push({
        id: `${seg.id}-a${k + 1}`,
        kind: "talking_point",
        textRequired: p.text.trim(),
        matchMode: "semantic",
        spokenForms: [],
        aliases: [],
        required: true,
        sourceQuote: p.sourceQuote,
        segmentId: seg.id,
        fromScript: true,
        short: p.shortLabel.trim().slice(0, 40) || undefined,
      });
    });
  }
  return items;
}


export type PrepPart = { id: string; title: string; text?: string; points: { id: string; text: string }[] };
/** Cues, openers and target times for the shoot (one Sonnet call, before recording, never live). */
export async function shootPrep(parts: PrepPart[], ctx?: CallCtx) {
  const out = await structured({
    model: MODEL_SMART,
    system: prepSystem,
    user: prepUser(parts),
    schema: PrepOut,
    maxTokens: 3000,
    effort: "low",
    label: "prep",
    timeoutMs: ctx?.timeoutMs ?? 40_000,
    maxRetries: ctx?.maxRetries,
    ctx,
  });
  const valid = new Set(parts.flatMap((p) => p.points.map((x) => x.id)));
  return out.parts
    .filter((p) => parts.some((x) => x.id === p.id))
    .map((p) => ({
      id: p.id,
      opener: p.opener.trim().slice(0, 120),
      targetSec: Math.max(10, Math.min(600, Math.round(p.targetSec))),
      cues: p.cues.filter((c) => valid.has(c.id)).map((c) => ({ id: c.id, cue: c.cue.trim().slice(0, 40) })),
    }));
}
