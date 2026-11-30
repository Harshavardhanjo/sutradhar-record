"use client";
// The on-video overlay, shared by the record screen and the guided sample (/sample).
//   PrompterLine: one big line right under the lens (top of the frame): the single most useful thing to say next.
//   SideRails: the parts of the script (left) and this part's points (right), on glass panels at the edges.
// `inFrame` sizes everything relative to the containing frame (container query units) instead of the screen.
import { shortLabel, StatusIcon } from "@/components/ui";
import type { Beat, Coverage, ItemStatus, MustSayItem } from "@/lib/types";

/**
 * M7 / S2-5: a tick from in-progress (interim) speech is provisional. It is drawn as a dashed, pulsing
 * "hearing ✓" instead of the solid ✓, because interim text can still change. Only finished text gives a ✓.
 */
function TickIcon({ status, provisional, className = "" }: { status: ItemStatus; provisional?: boolean; className?: string }) {
  if (status !== "said" || !provisional) return <StatusIcon status={status} className={status === "said" ? `pop ${className}` : className} />;
  return (
    <span
      className={`inline-flex h-6 w-6 shrink-0 animate-pulse items-center justify-center rounded-full border-2 border-dashed border-emerald-400/80 text-[13px] font-bold leading-none text-emerald-300/80 ${className}`}
      aria-label="hearing it"
      title="Hearing it: ticks for good when the sentence is finished"
    >
      ✓
    </span>
  );
}

export type HudProps = {
  beats: Beat[];
  items: MustSayItem[];
  coverage: Coverage;
  hearing: Set<string>;
  /** ids whose ✓ comes only from in-progress speech (drawn as "hearing ✓") */
  provisional?: Set<string>;
  segId: string | null;
  live: boolean;
  inFrame?: boolean;
  /** The AI's pick for the topic to cover next (any order), from the live check. */
  nextId?: string | null;
};

/** Topics still to cover, the AI's pick first, the rest in plan order. Points can be covered in any order. */
export const pickFirst = <T extends MustSayItem>(left: T[], nextId?: string | null) => {
  const pick = nextId ? left.find((i) => i.id === nextId) : undefined;
  return pick ? [pick, ...left.filter((i) => i !== pick)] : left;
};

export function hudState({ beats, items, coverage, segId }: HudProps) {
  const curIdx = Math.max(0, beats.findIndex((b) => b.id === segId));
  const cur = beats[curIdx];
  const next = beats[curIdx + 1];
  const segItems = (sid: string) => items.filter((i) => i.segmentId === sid);
  const unsaid = (sid: string) => segItems(sid).filter((x) => x.required && coverage[x.id]?.status !== "said");
  const brandIdx = beats.findIndex((b) => b.isIntegration);
  const brand = brandIdx >= 0 ? beats[brandIdx] : undefined;
  return { curIdx, cur, next, segItems, unsaid, brandIdx, brand, brandLeft: brand ? unsaid(brand.id) : [] };
}

export const pointerText = (i: MustSayItem) => (i.matchMode === "exact" ? i.textRequired : i.short && i.textRequired.length > 70 ? i.short : i.textRequired);
/** What the prompter shows for a point: a glanceable 2–4 word cue (codes, links and names exactly as written). */
export const cueOf = (i: MustSayItem) => (i.matchMode === "exact" ? i.textRequired : i.short?.trim() || i.textRequired.split(/\s+/).slice(0, 4).join(" "));

/** Brand lines in the order they're usually said (disclosure first); own points keep their script order. */
const SAY_ORDER: Record<string, number> = { disclosure: 0, brand_name: 1, talking_point: 2, claim: 2, product_fact: 2, promo_code: 3, price: 3, cta: 4, url: 5, handle: 5, hashtag: 6 };
export const inSayOrder = <T extends MustSayItem>(items: T[]) =>
  items
    .map((i, k) => ({ i, k }))
    .sort((a, b) => (SAY_ORDER[a.i.kind] ?? 2) - (SAY_ORDER[b.i.kind] ?? 2) || a.k - b.k)
    .map(({ i }) => i);

type Tone = "say" | "brand" | "back" | "warn" | "done";
const KICKER: Record<Tone, string> = {
  say: "bg-white/12 text-zinc-100",
  brand: "bg-amber-400 text-zinc-950",
  back: "bg-sky-400 text-zinc-950",
  warn: "bg-red-500 text-white",
  done: "bg-emerald-400 text-zinc-950",
};

export function PrompterLine(props: HudProps & { offScript: boolean }) {
  const { coverage, hearing, segId, live, offScript, inFrame } = props;
  const { curIdx, cur, next, unsaid, brandIdx, brand, brandLeft, segItems } = hudState(props);
  if (!cur) return null;
  const left = pickFirst(unsaid(cur.id), props.nextId);
  const say = left[0];
  const then = left[1];
  let kicker = `${cur.title} · ${curIdx + 1} of ${props.beats.length}`;
  let line = say ? cueOf(say) : next ? `Next: ${next.title}` : "That's everything. Wrap up when you're ready.";
  let sub = then ? `then: ${cueOf(then)}` : say && next ? `then: ${next.title}` : next ? (next.opener ? `“${next.opener}”` : next.cue) : "";
  let tone: Tone = say ? "say" : "done";
  if (!live && !segId) {
    kicker = "Up first";
    line = cur.title;
    sub = cur.opener ? `Open with: “${cur.opener}”` : say ? cueOf(say) : cur.cue;
  } else if (offScript) {
    tone = "back";
    kicker = "You're off script";
    line = `Back to ${cur.title}${say ? `: ${cueOf(say)}` : ""}`;
    sub = "";
  } else if (brand && cur.id === brand.id && brandLeft.length) {
    tone = "brand";
    kicker = "Brand time";
    line = cueOf(brandLeft[0]);
    sub = brandLeft.length > 1 ? `then: ${brandLeft.slice(1).map((i) => shortLabel(i)).join(" · ")}` : "";
    const c = coverage[brandLeft[0].id];
    if (c?.status === "maybe" && c.heard) sub = `Heard “${c.heard}”. Say it again, exactly.`;
  } else if (brand && curIdx > brandIdx && brandLeft.length) {
    tone = "warn";
    kicker = "Brand part not finished";
    line = `Still say: ${brandLeft.map((i) => shortLabel(i)).join(", ")}`;
    sub = say ? `then back to: ${cueOf(say)}` : "";
  } else if (brand && curIdx === brandIdx - 1 && !left.length) {
    tone = "brand";
    kicker = "Brand comes next";
    line = brand.title;
    sub = brandLeft.map((i) => shortLabel(i)).join(" · ");
  }
  const heard = say && hearing.has(say.id) && coverage[say.id]?.status !== "said";
  const total = segItems(cur.id).length;
  const doneCount = segItems(cur.id).filter((i) => coverage[i.id]?.status === "said").length;
  const sz = inFrame
    ? { kick: "text-[clamp(9px,1.45cqw,22px)] px-[0.8cqw] py-[0.3cqw]", line: `${line.length > 38 ? "text-[clamp(14px,2.6cqw,46px)]" : "text-[clamp(15px,3.3cqw,58px)]"} mt-[0.7cqw]`, sub: "text-[clamp(10px,1.6cqw,26px)] mt-[0.6cqw]" }
    : { kick: "text-sm lg:text-base px-2.5 py-1", line: "mt-2 text-[1.6rem] lg:text-[clamp(2.2rem,3.6vw,3.9rem)]", sub: "mt-2 text-base lg:text-2xl" };
  return (
    <div className={`mx-auto max-w-[92%] text-center ${inFrame ? "@2xl:max-w-[44cqw]" : ""}`} role="status" aria-live="polite">
      <p className="flex items-center justify-center gap-2">
        <span className={`inline-flex items-center rounded-full font-semibold tracking-wide ${KICKER[tone]} ${sz.kick}`}>{kicker}</span>
        {tone === "say" && total > 1 && <span className={`font-mono tabular text-zinc-400 ${inFrame ? "text-[1.3cqw]" : "text-sm lg:text-base"}`}>{`${doneCount}/${total}`}</span>}
      </p>
      <p
        key={line}
        className={`rise font-semibold leading-[1.08] tracking-[-0.02em] text-white ${sz.line}`}
        style={{ textShadow: "0 2px 24px rgba(0,0,0,.75)", textWrap: "balance" }}
      >
        <span className={heard || tone === "brand" ? "highlight" : ""}>{line}</span>
      </p>
      {sub && (
        <p className={`line-clamp-1 text-zinc-300 ${sz.sub}`} style={{ textShadow: "0 1px 12px rgba(0,0,0,.85)" }}>
          {sub}
        </p>
      )}
    </div>
  );
}

export function SideRails(props: HudProps & { onJump?: (id: string) => void }) {
  const { beats, coverage, hearing, provisional, segId, live, onJump, inFrame } = props;
  const { curIdx, cur, segItems } = hudState(props);
  const segState = (sid: string, i: number) => {
    const req = segItems(sid).filter((x) => x.required);
    const done = req.filter((x) => coverage[x.id]?.status === "said").length;
    if (req.length && done === req.length) return "done";
    if (segId && i < curIdx && done < req.length) return "missed";
    return "open";
  };
  if (!cur) return null;
  const pos = inFrame
    ? {
        left: "left-[2.2cqw] w-[19cqw] p-[0.9cqw] hidden @2xl:block",
        right: "right-[2.2cqw] w-[25cqw] p-[1.2cqw] space-y-[0.7cqw] hidden @2xl:block",
        txt: "text-[1.35cqw]",
        row: "py-[0.45cqw] pl-[0.8cqw] gap-[0.8cqw]",
        icon: "scale-[0.8] origin-left",
      }
    : {
        left: "left-4 xl:left-8 w-56 xl:w-64 p-3 hidden lg:block",
        right: "right-4 xl:right-8 w-72 xl:w-80 p-4 space-y-2.5 hidden lg:block",
        txt: "text-lg",
        row: "py-1.5 pl-3 gap-3",
        icon: "",
      };
  return (
    <>
      <nav aria-label="Parts of your script" className={`glass absolute z-10 -translate-y-1/2 ${inFrame ? "top-[60%]" : "top-1/2"} space-y-0.5 rounded-2xl ${pos.left}`}>
        {beats.map((b, i) => {
          const st = segState(b.id, i);
          const active = b.id === cur.id && !!(live || segId);
          const Row = onJump ? "button" : "div";
          return (
            <Row
              key={b.id}
              onClick={onJump ? () => onJump(b.id) : undefined}
              className={`flex w-full items-center rounded-lg text-left transition-colors ${pos.row} ${pos.txt} ${
                active ? (b.isIntegration ? "bg-amber-400/15 font-semibold text-amber-200" : "bg-white/10 font-semibold text-white") : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <span className="w-[1.4em] shrink-0 text-center font-mono tabular">
                {st === "done" ? <span className="text-emerald-400">✓</span> : st === "missed" ? <span className="text-red-400">!</span> : i + 1}
              </span>
              <span className="truncate">{b.title}</span>
            </Row>
          );
        })}
      </nav>
      <ul aria-label={`Points in ${cur.title}`} className={`glass absolute z-10 -translate-y-1/2 ${inFrame ? "top-[60%]" : "top-1/2"} rounded-2xl ${pos.right}`}>
        {segItems(cur.id).map((i) => {
          const st = coverage[i.id]?.status ?? "missing";
          const prov = st === "said" && !!provisional?.has(i.id);
          const h = (hearing.has(i.id) && st !== "said") || prov;
          return (
            <li key={`${i.id}-${st}-${prov}`} className={`flex items-start leading-snug ${pos.txt} ${inFrame ? "gap-[0.7cqw]" : "gap-3"}`}>
              <span className={`pt-[0.1em] ${pos.icon}`}>
                <TickIcon status={st} provisional={prov} />
              </span>
              <span className={st === "said" && !prov ? "text-zinc-500 line-through decoration-zinc-600" : h ? "highlight" : "text-zinc-100"}>{cueOf(i)}</span>
            </li>
          );
        })}
        {!segItems(cur.id).length && <li className={`text-zinc-400 ${pos.txt}`}>{cur.cue}</li>}
      </ul>
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------
// Part-by-part shooting: the creator records one part at a time. The prompter only ever shows THIS part.
// Layout: one translucent strip across the top (like teleprompter glass), nothing over the face, a small
// checklist in the bottom corner, the shot list only between takes.

export type PartStatus = { kept?: boolean; takes: number };

export type PartHudProps = {
  beats: Beat[];
  items: MustSayItem[]; // this part's spoken items (forbidden excluded)
  coverage: Coverage;
  hearing: Set<string>;
  /** ids whose ✓ comes only from in-progress speech (drawn as "hearing ✓") */
  provisional?: Set<string>;
  partId: string;
  live: boolean;
  elapsedMs: number;
  offScript?: boolean;
  inFrame?: boolean;
  /** The AI's pick for the topic to cover next (any order), from the live check. */
  nextId?: string | null;
};

function partInfo({ beats, items, coverage, partId, nextId }: Pick<PartHudProps, "beats" | "items" | "coverage" | "partId" | "nextId">) {
  const idx = Math.max(0, beats.findIndex((b) => b.id === partId));
  const part = beats[idx];
  const next = beats[idx + 1];
  const own = inSayOrder(items.filter((i) => i.segmentId === partId));
  const left = pickFirst(
    own.filter((i) => i.required && coverage[i.id]?.status !== "said"),
    nextId,
  );
  const done = own.filter((i) => coverage[i.id]?.status === "said").length;
  return { idx, part, next, own, left, done };
}

/**
 * The part prompter: one panel under the lens, so the eyes never leave the camera. Before the take: how to open
 * the part. During: a label ("Cover next"), the topic to cover next in big type (the AI's pick, any order), and
 * every other topic of the part as chips: open ones bright, covered ones ticked and faded. Time against the
 * part's target runs along the bottom edge. When the part is covered: "that's the part" and what comes next.
 */
export function PartPrompter(props: PartHudProps) {
  const { beats, coverage, hearing, provisional, live, elapsedMs, offScript, inFrame } = props;
  const { idx, part, next, own, left } = partInfo(props);
  if (!part) return null;
  const brand = !!part.isIntegration;
  let tone: Tone = brand ? "brand" : "say";
  let label = "";
  let line: string;
  let sub = "";
  const say = left[0];
  if (!live) {
    label = "Up next";
    line = part.opener ? `“${part.opener}”` : say ? cueOf(say) : part.title;
    sub = part.opener ? "Open with this, then cover the topics" : `${own.length} ${own.length === 1 ? "topic" : "topics"}, any order`;
  } else if (offScript && say) {
    tone = "back";
    label = "Back to";
    line = cueOf(say);
  } else if (say) {
    label = say.matchMode === "exact" ? "Say exactly" : brand ? "Brand line next" : "Cover next";
    line = cueOf(say);
    const c = coverage[say.id];
    if (c?.status === "maybe" && c.heard && say.matchMode === "exact") sub = `Heard “${c.heard}”. Say it again, exactly.`;
  } else {
    tone = "done";
    label = "Part covered";
    line = "That’s the part. Stop when you’re ready.";
    sub = next ? `Next: ${next.title}` : "That’s the last part.";
  }
  const heard = say && hearing.has(say.id) && coverage[say.id]?.status !== "said";
  const target = part.targetSec ? part.targetSec * 1000 : 0;
  const f = target ? Math.min(1, elapsedMs / target) : 0;
  const over = target > 0 && elapsedMs > target;
  const covered = own.length - left.length;
  // the other topics as chips: still open first (in the order they're suggested), then the covered ones
  const isDone = (id: string) => coverage[id]?.status === "said";
  const chips = live ? [...left.filter((i) => i !== say), ...own.filter((i) => isDone(i.id) || !i.required)] : [];
  const sz = inFrame
    ? {
        box: "w-[64cqw] rounded-[1.4cqw] px-[2cqw] pt-[1cqw] pb-[1.3cqw]",
        meta: "text-[clamp(8px,1.2cqw,18px)] gap-[1cqw]",
        label: "text-[clamp(7px,1.05cqw,16px)] px-[0.7cqw] py-[0.15cqw] mt-[0.6cqw]",
        line: line.length > 34 ? "text-[clamp(13px,2.6cqw,46px)] mt-[0.4cqw]" : "text-[clamp(15px,3.3cqw,58px)] mt-[0.4cqw]",
        sub: "text-[clamp(9px,1.45cqw,24px)] mt-[0.3cqw]",
        chips: "mt-[0.8cqw] gap-[0.5cqw]",
        chip: "text-[clamp(8px,1.2cqw,18px)] px-[0.8cqw] py-[0.2cqw]",
      }
    : {
        box: "w-[min(94vw,62rem)] rounded-2xl px-5 pt-3 pb-4 lg:px-8 lg:pt-4 lg:pb-5",
        meta: "text-sm lg:text-base gap-3",
        label: "text-xs lg:text-sm px-2.5 py-0.5 mt-2",
        line: "mt-1 text-[1.8rem] lg:text-[clamp(2.4rem,3.8vw,4rem)]",
        sub: "mt-1 text-base lg:text-xl",
        chips: "mt-3 gap-2",
        chip: "text-sm lg:text-base px-3 py-1",
      };
  const labelTone =
    tone === "brand" ? "bg-amber-400 text-zinc-950" : tone === "back" ? "bg-sky-400 text-zinc-950" : tone === "done" ? "bg-emerald-400 text-zinc-950" : "bg-white text-zinc-950";
  // N5: off script in part mode → the whole panel turns blue-ringed, "Back to: <topic>"
  const ring = tone === "back" ? "ring-4 ring-sky-400" : tone === "brand" && live ? "ring-2 ring-amber-400/70" : "";
  return (
    <div className={`glass relative mx-auto overflow-hidden text-center ${sz.box} ${ring}`} role="status" aria-live="polite">
      <div className={`flex items-center justify-between font-semibold ${sz.meta}`}>
        <span className="flex min-w-0 items-center gap-[0.6em] text-zinc-300">
          <span className="tabular text-zinc-500">
            {idx + 1}/{beats.length}
          </span>
          <span className="truncate">{part.title}</span>
        </span>
        <span className={`shrink-0 tabular ${over ? "text-amber-300" : "text-zinc-400"}`}>
          {live && own.length > 0 && (
            <span className="mr-[0.9em] text-emerald-300">
              {covered}/{own.length} covered
            </span>
          )}
          {live ? `${Math.floor(elapsedMs / 1000)}s${target ? ` / ${part.targetSec}s` : ""}` : target ? `~${part.targetSec}s` : ""}
        </span>
      </div>
      <p className={`mx-auto inline-block rounded-full font-bold uppercase tracking-[0.12em] ${labelTone} ${sz.label}`}>{label}</p>
      <p key={line} className={`rise font-semibold leading-[1.08] tracking-[-0.02em] text-white ${sz.line}`} style={{ textWrap: "balance" }}>
        <span className={heard || (brand && live && tone === "brand") ? "highlight" : ""}>{line}</span>
      </p>
      {sub && <p className={`line-clamp-1 text-zinc-300 ${sz.sub}`}>{sub}</p>}
      {chips.length > 0 && (
        <ul className={`flex flex-wrap justify-center ${sz.chips}`} aria-label="Other topics in this part">
          {chips.map((i) => {
            const d = isDone(i.id);
            const prov = d && !!provisional?.has(i.id);
            return (
              <li
                key={`${i.id}-${d}-${prov}`}
                className={`rounded-full border font-medium ${sz.chip} ${
                  prov
                    ? "animate-pulse border-dashed border-emerald-400 text-emerald-200"
                    : d
                      ? "border-transparent bg-emerald-400/15 text-emerald-300/80"
                      : i.matchMode === "exact"
                        ? "border-amber-400/70 bg-amber-400/10 text-amber-100"
                        : "border-white/25 bg-white/10 text-zinc-100"
                }`}
              >
                {d ? "✓ " : ""}
                {cueOf(i)}
              </li>
            );
          })}
        </ul>
      )}
      {live && target > 0 && (
        <span className="absolute inset-x-0 bottom-0 h-[4px] bg-white/10" aria-hidden>
          <span className={`block h-full transition-[width] duration-500 ${over ? "bg-amber-400" : "bg-emerald-400/80"}`} style={{ width: `${f * 100}%` }} />
        </span>
      )}
    </div>
  );
}

/**
 * Part mode rails: the shot list (left) only between takes; during a take just a small checklist of this
 * part's cues in the bottom-right corner, done ones folding away.
 */
export function PartRails(props: PartHudProps & { status: Record<string, PartStatus>; onPick?: (id: string) => void; liveList?: boolean }) {
  const { beats, coverage, hearing, provisional, partId, inFrame, status, onPick, live, liveList = true } = props;
  const { own, left } = partInfo(props);
  const pos = inFrame
    ? {
        left: "left-[2.2cqw] top-1/2 -translate-y-1/2 w-[19cqw] p-[0.9cqw] hidden @2xl:block",
        right: "right-[2.2cqw] bottom-[5.5cqw] w-[21cqw] p-[1cqw] space-y-[0.5cqw] hidden @2xl:block",
        txt: "text-[1.25cqw]",
        row: "py-[0.45cqw] pl-[0.8cqw] gap-[0.8cqw]",
        icon: "scale-[0.7] origin-left",
      }
    : {
        left: "left-4 xl:left-8 top-1/2 -translate-y-1/2 w-56 xl:w-64 p-3 hidden lg:block",
        right: "right-4 xl:right-8 bottom-32 w-64 p-3 space-y-1.5 hidden lg:block",
        txt: "text-base",
        row: "py-1.5 pl-3 gap-3",
        icon: "scale-90 origin-left",
      };
  const done = (id: string) => Number(coverage[id]?.status === "said" && !provisional?.has(id));
  // the topic to cover next on top, then the rest still open, covered ones folding to the bottom
  const rank = (id: string) => {
    if (done(id)) return left.length + 1;
    const k = left.findIndex((i) => i.id === id);
    return k >= 0 ? k : left.length; // being heard (provisional ✓): after the open topics, before the covered ones
  };
  const ordered = [...own].sort((a, b) => rank(a.id) - rank(b.id));
  const upNext = left[0]?.id;
  return (
    <>
      {!live && (
        <nav aria-label="Shot list" className={`glass absolute z-10 space-y-0.5 rounded-2xl ${pos.left}`}>
          {beats.map((b, i) => {
            const st = status[b.id] ?? { takes: 0 };
            const active = b.id === partId;
            const Row = onPick ? "button" : "div";
            return (
              <Row
                key={b.id}
                onClick={onPick ? () => onPick(b.id) : undefined}
                className={`flex w-full items-center rounded-lg text-left ${pos.row} ${pos.txt} ${active ? (b.isIntegration ? "bg-amber-400/15 font-semibold text-amber-200" : "bg-white/10 font-semibold text-white") : "text-zinc-400"}`}
              >
                <span className="w-[1.4em] shrink-0 text-center font-mono tabular">{st.kept ? <span className="text-emerald-400">✓</span> : i + 1}</span>
                <span className="min-w-0 flex-1 truncate">{b.title}</span>
                {st.takes > 0 && !st.kept && <span className="shrink-0 pr-[0.5em] font-mono text-[0.75em] text-zinc-500">{st.takes}×</span>}
              </Row>
            );
          })}
        </nav>
      )}
      {live && liveList && own.length > 0 && (
        <ul aria-label="Points in this part" className={`glass absolute z-10 rounded-xl opacity-90 ${pos.right}`}>
          {ordered.map((i) => {
            const st = coverage[i.id]?.status ?? "missing";
            const prov = st === "said" && !!provisional?.has(i.id);
            const h = (hearing.has(i.id) && st !== "said") || prov;
            return (
              <li key={`${i.id}-${st}-${prov}`} className={`flex items-center leading-snug ${pos.txt} ${inFrame ? "gap-[0.5cqw]" : "gap-2"} ${st === "said" && !prov ? "opacity-50" : ""}`}>
                <span className={pos.icon}>
                  <TickIcon status={st} provisional={prov} />
                </span>
                <span className={`truncate ${st === "said" && !prov ? "text-zinc-400 line-through decoration-zinc-600" : h || i.id === upNext ? "highlight font-semibold" : "font-medium text-zinc-100"}`}>
                  {i.id === upNext && st !== "said" ? "→ " : ""}
                  {cueOf(i)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

/** Part status for the shot list: takes so far and whether one is kept. */
export function partStatus(beats: Beat[], takes: { partId?: string; keep?: boolean; parentTakeId?: string | null }[]): Record<string, PartStatus> {
  const out: Record<string, PartStatus> = {};
  for (const b of beats) {
    const ts = takes.filter((t) => t.partId === b.id && !t.parentTakeId);
    out[b.id] = { takes: ts.length, kept: ts.some((t) => t.keep) };
  }
  return out;
}
