"use client";
// The on-video overlay, shared by the record screen and the guided sample (/sample).
//   PrompterLine: one big line right under the lens (top of the frame): the single most useful thing to say next.
//   SideRails: the parts of the script (left) and this part's points (right), on glass panels at the edges.
// `inFrame` sizes everything relative to the containing frame (container query units) instead of the screen.
import { shortLabel, StatusIcon } from "@/components/ui";
import type { Beat, Coverage, MustSayItem } from "@/lib/types";

export type HudProps = {
  beats: Beat[];
  items: MustSayItem[];
  coverage: Coverage;
  hearing: Set<string>;
  segId: string | null;
  live: boolean;
  inFrame?: boolean;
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
  const left = unsaid(cur.id);
  const say = left[0];
  const then = left[1];
  let kicker = `${cur.title} · ${curIdx + 1} of ${props.beats.length}`;
  let line = say ? pointerText(say) : next ? `Next: ${next.title}` : "That's everything. Wrap up when you're ready.";
  let sub = then ? `then: ${pointerText(then)}` : say && next ? `then: ${next.title}` : next ? next.cue : "";
  let tone: Tone = say ? "say" : "done";
  if (!live && !segId) {
    kicker = "Up first";
    line = cur.title;
    sub = say ? pointerText(say) : cur.cue;
  } else if (offScript) {
    tone = "back";
    kicker = "You're off script";
    line = `Back to ${cur.title}${say ? `: ${pointerText(say)}` : ""}`;
    sub = "";
  } else if (brand && cur.id === brand.id && brandLeft.length) {
    tone = "brand";
    kicker = "Brand time";
    line = pointerText(brandLeft[0]);
    sub = brandLeft.length > 1 ? `then: ${brandLeft.slice(1).map((i) => shortLabel(i)).join(" · ")}` : "";
    const c = coverage[brandLeft[0].id];
    if (c?.status === "maybe" && c.heard) sub = `Heard “${c.heard}”. Say it again, exactly.`;
  } else if (brand && curIdx > brandIdx && brandLeft.length) {
    tone = "warn";
    kicker = "Brand part not finished";
    line = `Still say: ${brandLeft.map((i) => shortLabel(i)).join(", ")}`;
    sub = say ? `then back to: ${pointerText(say)}` : "";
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
  const { beats, coverage, hearing, segId, live, onJump, inFrame } = props;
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
          const h = hearing.has(i.id) && st !== "said";
          return (
            <li key={`${i.id}-${st}`} className={`flex items-start leading-snug ${pos.txt} ${inFrame ? "gap-[0.7cqw]" : "gap-3"}`}>
              <span className={`pt-[0.1em] ${pos.icon}`}>
                <StatusIcon status={st} className={st === "said" ? "pop" : ""} />
              </span>
              <span className={st === "said" ? "text-zinc-500 line-through decoration-zinc-600" : h ? "highlight" : "text-zinc-100"}>{pointerText(i)}</span>
            </li>
          );
        })}
        {!segItems(cur.id).length && <li className={`text-zinc-400 ${pos.txt}`}>{cur.cue}</li>}
      </ul>
    </>
  );
}
