"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, ErrorBox, KIND_LABEL, MicIcon, Spinner } from "@/components/ui";
import { VoiceInput } from "@/components/VoiceInput";
import { useProject } from "@/lib/store/local";
import { exactItemsIn, parseScript } from "@/lib/script/parse";
import { DEMO_SCRIPT } from "@/lib/demo";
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

  return (
    <div className="flex flex-col gap-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight" style={{ fontStretch: "85%" }}>
          Your script
        </h1>
        <p className="max-w-prose text-zinc-400">
          {editing
            ? "Paste or speak it. Start each part with a heading like Hook:, Story: or Brand:, and put each point you want to make on its own line starting with a dash."
            : "Each card is one part of your video. While you record, OnCue follows which card you're on and ticks each point as you make it."}
        </p>
      </div>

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
            <Button variant="ghost" onClick={() => setText(DEMO_SCRIPT)}>
              Use a sample script
            </Button>
          )}
        </>
      ) : (
        <>
          {error && <ErrorBox>{error}</ErrorBox>}
          {busy && <Spinner label="Finding the pointers in your script…" />}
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
            onClick={() => {
              update((p) => ({ ...p, confirmed: true }));
              router.push(`/p/${id}/record`);
            }}
          >
            <span className="h-2.5 w-2.5 rounded-full bg-white" aria-hidden /> Go to recording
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
            </span>
            <button className="shrink-0 font-sans text-xs text-zinc-500 hover:text-zinc-300" onClick={() => onToggleRequired(p.id)} title="Must say or optional">
              {p.required ? "Must" : "Optional"}
            </button>
            <button className="shrink-0 font-sans text-zinc-500 hover:text-red-400" aria-label={`Remove "${p.textRequired}"`} onClick={() => onRemove(p.id)}>
              ×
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
