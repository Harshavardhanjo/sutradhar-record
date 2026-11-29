"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, ErrorBox, KIND_LABEL, MicIcon, Spinner } from "@/components/ui";
import { VoiceInput } from "@/components/VoiceInput";
import { LanguagePicker } from "@/components/LanguagePicker";
import { projectLang, sttHint } from "@/lib/match/lang";
import { IconX } from "@/components/Icons";
import { useProject } from "@/lib/store/local";
import { exactItemsIn, parseScript } from "@/lib/script/parse";
import { MONEY_SCRIPT } from "@/lib/money";
import type { Beat, MustSayItem, Project } from "@/lib/types";

const uid = () => Math.random().toString(36).slice(2, 8);

export default function ScriptPage() {
  const { project: id } = useParams<{ project: string }>();
  const router = useRouter();
  const { project, update } = useProject(id);
  const [text, setText] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [prepping, setPrepping] = useState(false);

  useEffect(() => {
    if (!project) return;
    setText(project.script?.rawText ?? "");
    setEditing(!project.script?.rawText || project.mode !== "script");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id]);

  if (!project) return <Spinner />;

  const segments = project.mode === "script" ? project.beats : [];
  const brandSeg = segments.find((s) => s.isIntegration);
  const brandItems = project.items.filter((i) => i.segmentId && i.segmentId === brandSeg?.id && !i.id.startsWith(`${brandSeg?.id}-`));

  const split = async () => {
    if (text.trim().length < 10) {
      setError("Paste or speak your script first.");
      return;
    }
    setError(null);
    const parsed = parseScript(text);
    // keep brand must-says (from a brief) and move them into the new brand segment
    const newBrand = parsed.segments.find((s) => s.isIntegration);
    const keep = project.items.filter((i) => !i.segmentId || !/^s\d+-/.test(i.id));
    const kept = keep.map((i) => (i.segmentId && !i.nonSpoken && i.matchMode !== "forbidden" ? { ...i, segmentId: newBrand?.id ?? i.segmentId } : i));
    update((p) => ({
      ...p,
      mode: "script",
      script: { rawText: text, source: p.script?.source ?? "paste" },
      beats: parsed.segments,
      items: [...parsed.pointers, ...kept],
      title: p.title === "New brand video" ? `${parsed.segments[0]?.cue.replace(/…$/, "").slice(0, 40) || "My video"}` : p.title,
    }));
    setEditing(false);
    // Segments without bullet points: ask Claude to find pointers (verbatim-checked).
    const bare = parsed.segments.filter((s) => !parsed.pointers.some((p) => p.segmentId === s.id && p.kind === "talking_point") && !s.isIntegration && (s.text ?? "").length > 20);
    if (!bare.length) return;
    setBusy(true);
    try {
      const res = await fetch("/api/script", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ segments: bare.map((s) => ({ id: s.id, title: s.title, text: s.text ?? "" })) }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      update((p) => ({ ...p, items: [...p.items, ...(j.items as MustSayItem[])] }));
    } catch (e) {
      setError(`${(e as Error).message || "Couldn't find pointers automatically"}. Add pointers yourself below, or use "- " bullets in your script.`);
    } finally {
      setBusy(false);
    }
  };

  const setSeg = (sid: string, fn: (b: Beat) => Beat) => update((p) => ({ ...p, beats: p.beats.map((b) => (b.id === sid ? fn(b) : b)) }));
  const setBrand = (sid: string) =>
    update((p: Project) => {
      const old = p.beats.find((b) => b.isIntegration)?.id;
      return {
        ...p,
        beats: p.beats.map((b) => ({ ...b, isIntegration: b.id === sid ? true : undefined })),
        // brand must-says follow the brand segment
        items: p.items.map((i) => (old && i.segmentId === old && !i.id.startsWith(`${old}-`) ? { ...i, segmentId: sid } : i)),
      };
    });
  const addPointer = (sid: string, t: string) => {
    if (!t.trim()) return;
    const n = uid();
    const base: MustSayItem = {
      id: `${sid}-u${n}`,
      kind: "talking_point",
      textRequired: t.trim(),
      matchMode: "semantic",
      spokenForms: [],
      aliases: [],
      required: true,
      sourceQuote: "",
      segmentId: sid,
      fromScript: true,
      short: t.trim().split(/\s+/).slice(0, 4).join(" "),
    };
    update((p) => ({ ...p, items: [...p.items, base, ...exactItemsIn(t, sid, `${sid}-u${n}`)] }));
  };
  const removeItem = (iid: string) => update((p) => ({ ...p, items: p.items.filter((i) => i.id !== iid) }));
  const setItem = (iid: string, fn: (i: MustSayItem) => MustSayItem) => update((p) => ({ ...p, items: p.items.map((x) => (x.id === iid ? fn(x) : x)) }));

  /** Shoot prep: the AI suggests cues, openers and target times. The creator's edits are never overwritten. */
  const prep = async (force = false) => {
    const parts = segments
      .filter((s) => force || !s.opener || !s.targetSec)
      .map((s) => ({
        id: s.id,
        title: s.title,
        text: (s.text ?? "").slice(0, 1500),
        points: project.items.filter((i) => i.segmentId === s.id && !i.nonSpoken && i.matchMode !== "forbidden").map((i) => ({ id: i.id, text: i.textRequired })),
      }));
    if (!parts.length) return true;
    setPrepping(true);
    setError(null);
    try {
      const res = await fetch("/api/prep", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ parts }) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      const out = j.parts as { id: string; opener: string; targetSec: number; cues: { id: string; cue: string }[] }[];
      const cue = new Map(out.flatMap((x) => x.cues.map((c) => [c.id, c.cue] as const)));
      update((p) => ({
        ...p,
        beats: p.beats.map((b) => {
          const o = out.find((x) => x.id === b.id);
          return o ? { ...b, opener: force || !b.opener ? o.opener : b.opener, targetSec: force || !b.targetSec ? o.targetSec : b.targetSec } : b;
        }),
        // exact items (codes, links) keep their exact text as the cue
        items: p.items.map((i) => (cue.has(i.id) && i.matchMode === "semantic" && (force || !i.cueEdited) ? { ...i, short: cue.get(i.id) } : i)),
      }));
      return true;
    } catch (e) {
      setError(`${(e as Error).message || "Couldn't prepare cues"}. You can still shoot: cues fall back to the first words of each point.`);
      return false;
    } finally {
      setPrepping(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight" style={{ fontStretch: "85%" }}>
          Your script
        </h1>
        <p className="max-w-prose text-zinc-400">
          {editing
            ? "Paste or speak it. Start each part with a heading like Hook:, Story: or Brand:, and put each point you want to make on its own line starting with a dash."
            : "Each card is one part of your video, and you'll shoot them one at a time. The cue under each point is what the prompter shows while you talk; the opening line gets you into the part. Change anything: it's your video."}
        </p>
      </div>

      {project && <LanguagePicker project={project} onChange={(language) => update((p) => ({ ...p, language }))} />}

      {editing ? (
        <>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={"HOOK:\n- …\n\nSTORY:\n- …\n\nBRAND:\n…\n\nCTA:\n- …"}
            className="index-card ruled min-h-72 w-full rounded-sm px-5 pb-4 pt-[7px] font-script text-[15px] leading-8 text-zinc-100 outline-none"
          />
          <VoiceInput
            compact
            label="Speak your script"
            languageHint={sttHint(projectLang(project))}
            hint="Say the part names (hook, story, brand) as you go. You can fix the text afterwards."
            onText={(t) => {
              setText((x) => (x ? `${x}\n${t}` : t));
              update((p) => ({ ...p, script: { rawText: p.script?.rawText ?? "", source: "voice" } }));
            }}
          />
          {error && <ErrorBox>{error}</ErrorBox>}
          <Button onClick={split} disabled={!text.trim()} className="min-h-12">
            Make the cards
          </Button>
          {!text && (
            <Button variant="ghost" onClick={() => setText(MONEY_SCRIPT)}>
              Use a sample script
            </Button>
          )}
        </>
      ) : (
        <>
          {error && <ErrorBox>{error}</ErrorBox>}
          {busy && <Spinner label="Finding the pointers in your script…" />}
          {prepping && <Spinner label="Writing short cues and opening lines…" />}
          {!busy && !prepping && segments.length > 0 && (
            <button className="self-start text-sm text-zinc-300 underline underline-offset-4 hover:text-white" onClick={() => prep(true)}>
              {segments.every((s) => s.opener) ? "Suggest new cues and opening lines" : "Suggest cues and opening lines"}
            </button>
          )}
          <ol className="space-y-5">
            {segments.map((s, i) => (
              <SegmentCard
                key={s.id}
                index={i}
                seg={s}
                items={project.items.filter((it) => it.segmentId === s.id)}
                isBrand={!!s.isIntegration}
                onBrand={() => setBrand(s.id)}
                onTitle={(t) => setSeg(s.id, (b) => ({ ...b, title: t }))}
                onAdd={(t) => addPointer(s.id, t)}
                onRemove={removeItem}
                onToggleRequired={(iid) => update((p) => ({ ...p, items: p.items.map((x) => (x.id === iid ? { ...x, required: !x.required } : x)) }))}
                onOpener={(t) => setSeg(s.id, (b) => ({ ...b, opener: t }))}
                onTarget={(n) => setSeg(s.id, (b) => ({ ...b, targetSec: n }))}
                onCue={(iid, t) => setItem(iid, (x) => ({ ...x, short: t, cueEdited: true }))}
                projectId={id}
                brandCount={s.isIntegration ? brandItems.length : 0}
              />
            ))}
          </ol>
          <button className="self-start text-sm text-zinc-400 underline underline-offset-4" onClick={() => setEditing(true)}>
            Edit the script text
          </button>
        </>
      )}

      {!editing && segments.length > 0 && (
        <div className="sticky bottom-0 -mx-4 mt-2 flex gap-2 border-t border-zinc-800 bg-zinc-950/95 px-4 pt-3 safe-bottom">
          <Button
            variant="record"
            className="min-h-12 flex-1"
            disabled={prepping || busy}
            onClick={async () => {
              update((p) => ({ ...p, confirmed: true }));
              await prep(false); // only parts not prepared yet; never blocks the shoot if it fails
              router.push(`/p/${id}/record`);
            }}
          >
            <span className="h-2.5 w-2.5 rounded-full bg-white" aria-hidden /> {prepping ? "Preparing cues…" : "Go to the shoot"}
          </Button>
        </div>
      )}
    </div>
  );
}

function SegmentCard({
  index,
  seg,
  items,
  isBrand,
  onBrand,
  onTitle,
  onAdd,
  onRemove,
  onToggleRequired,
  projectId,
  brandCount,
  onOpener,
  onTarget,
  onCue,
}: {
  index: number;
  seg: Beat;
  items: MustSayItem[];
  isBrand: boolean;
  onBrand: () => void;
  onTitle: (t: string) => void;
  onAdd: (t: string) => void;
  onRemove: (id: string) => void;
  onToggleRequired: (id: string) => void;
  projectId: string;
  brandCount: number;
  onOpener: (t: string) => void;
  onTarget: (n: number) => void;
  onCue: (id: string, t: string) => void;
}) {
  const [adding, setAdding] = useState("");
  const [showText, setShowText] = useState(false);
  const pointers = items.filter((i) => i.matchMode !== "forbidden" && !i.nonSpoken);
  // prose only (bullet lines are already shown as pointers)
  const prose = (seg.text ?? "")
    .split(/\n/)
    .filter((l) => !/^\s*(?:[-*•→–▪]|\d+[.)])\s+/.test(l))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  return (
    <li className="index-card rounded-sm">
      <div className="flex items-baseline gap-3 px-5 pt-3">
        <span className="text-lg font-bold text-zinc-500 tabular" style={{ fontStretch: "85%" }}>
          {index + 1}
        </span>
        <input
          value={seg.title}
          onChange={(e) => onTitle(e.target.value)}
          className="min-w-0 flex-1 bg-transparent text-xl font-bold outline-none"
          style={{ fontStretch: "85%" }}
          aria-label="Card title"
        />
        {isBrand ? (
          <span className="highlight px-1 text-sm font-semibold text-zinc-100">Brand goes here</span>
        ) : (
          <button onClick={onBrand} className="text-sm text-zinc-500 underline-offset-4 hover:text-zinc-300 hover:underline">
            Put the brand here
          </button>
        )}
      </div>
      <div className="flex items-center gap-2 px-5 pt-2">
        <span className="shrink-0 font-mono text-xs uppercase tracking-wider text-zinc-400">Open with</span>
        <input
          value={seg.opener ?? ""}
          onChange={(e) => onOpener(e.target.value)}
          placeholder="How you'll start this part (optional)"
          className="min-w-0 flex-1 rounded-lg bg-white/[.04] px-2 py-1 text-[15px] italic text-zinc-200 outline-none placeholder:not-italic placeholder:text-zinc-600 focus:bg-white/[.07]"
          aria-label={`Opening line for ${seg.title}`}
        />
        <label className="flex shrink-0 items-center gap-1 font-mono text-xs text-zinc-500" title="Target length of this part">
          <input
            type="number"
            min={5}
            max={600}
            value={seg.targetSec ?? ""}
            onChange={(e) => onTarget(Math.max(5, Math.min(600, Number(e.target.value) || 0)))}
            placeholder="—"
            className="w-12 rounded-md bg-white/[.04] px-1 py-1 text-right text-zinc-300 outline-none"
            aria-label={`Target seconds for ${seg.title}`}
          />
          s
        </label>
      </div>
      {prose && (
        <button className="px-5 pt-1 text-left text-sm text-zinc-500" onClick={() => setShowText(!showText)}>
          {showText || prose.length <= 110 ? prose : `${prose.slice(0, 110)}… show all`}
        </button>
      )}
      <ul className="ruled mt-2 px-5 font-script text-[15px] leading-8">
        {pointers.map((p) => (
          <li key={p.id} className={`group flex items-start gap-3 ${p.required ? "" : "text-zinc-500"}`}>
            <span className={`min-w-0 flex-1 ${p.matchMode === "exact" ? "font-bold" : ""}`}>
              {p.textRequired}
              {p.matchMode === "exact" && <span className="ml-2 font-sans text-xs font-normal text-zinc-500">{KIND_LABEL[p.kind]}, said exactly</span>}
              {p.matchMode === "semantic" && (
                <span className="flex items-center gap-1.5 pb-1 leading-5">
                  <span className="font-mono text-xs uppercase tracking-wider text-zinc-500">cue</span>
                  <input
                    value={p.short ?? ""}
                    onChange={(e) => onCue(p.id, e.target.value)}
                    placeholder="2–4 words"
                    className="min-w-0 flex-1 bg-transparent text-sm font-semibold text-emerald-300 outline-none placeholder:font-normal placeholder:text-zinc-600"
                    aria-label={`Prompter cue for "${p.textRequired}"`}
                  />
                </span>
              )}
            </span>
            <button className="shrink-0 font-sans text-xs text-zinc-500 hover:text-zinc-300" onClick={() => onToggleRequired(p.id)} title="Must say or optional">
              {p.required ? "Must" : "Optional"}
            </button>
            <button className="-my-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-zinc-500 hover:bg-red-500/10 hover:text-red-400" aria-label={`Remove "${p.textRequired}"`} onClick={() => onRemove(p.id)}>
              <IconX className="h-4 w-4" />
            </button>
          </li>
        ))}
        {!pointers.length && <li className="font-sans text-sm text-zinc-500">No points yet. Add what you want to say in this part.</li>}
        <li className="flex items-center gap-2">
          <input
            value={adding}
            onChange={(e) => setAdding(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                onAdd(adding);
                setAdding("");
              }
            }}
            placeholder="Add a point and press Enter"
            className="min-h-8 min-w-0 flex-1 bg-transparent font-script text-[15px] outline-none placeholder:text-zinc-600"
          />
          <VoiceAdd onText={(t) => onAdd(t)} />
        </li>
      </ul>
      {isBrand && (
        <Link href={`/p/${projectId}/brief`} className="block border-t border-zinc-800 px-5 py-3 text-sm text-zinc-300 hover:text-zinc-100">
          {brandCount ? `${brandCount} lines from the brand's brief are on this card. Edit the brief` : "Add the brand's brief: what they need you to say, and what you must never say"}
        </Link>
      )}
      <div className="h-3" />
    </li>
  );
}

function VoiceAdd({ onText }: { onText: (t: string) => void }) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-800 hover:text-zinc-100" onClick={() => setOpen(true)} aria-label="Add a point by voice">
        <MicIcon />
      </button>
    );
  return (
    <div className="w-40">
      <VoiceInput
        compact
        label="Say it"
        onText={(t) => {
          onText(t);
          setOpen(false);
        }}
      />
    </div>
  );
}
