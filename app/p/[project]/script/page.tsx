"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, ErrorBox, KIND_LABEL, Spinner } from "@/components/ui";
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
      setError("Script thoda aur likho — paste or speak your script first.");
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
      short: t.trim().split(/\s+/).slice(0, 4).join(" "),
    };
    update((p) => ({ ...p, items: [...p.items, base, ...exactItemsIn(t, sid, `${sid}-u${n}`)] }));
  };
  const removeItem = (iid: string) => update((p) => ({ ...p, items: p.items.filter((i) => i.id !== iid) }));

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-bold">Your script</h1>
        <p className="text-sm text-zinc-400">
          Paste or speak your script. Use headings like <b>HOOK:</b> <b>STORY:</b> <b>BRAND:</b> and <b>- bullets</b> for the points you must make. While you record,
          Sutradhar follows which segment you&apos;re in and ticks each pointer as you say it.
        </p>
      </div>

      {editing ? (
        <>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={"HOOK:\n- …\n\nSTORY:\n- …\n\nBRAND:\n…\n\nCTA:\n- …"}
            className="min-h-64 w-full rounded-xl border border-zinc-800 bg-zinc-900 p-3 font-mono text-[14px] leading-relaxed text-zinc-100 outline-none focus:border-amber-400"
          />
          <VoiceInput
            compact
            label="Speak your script"
            hint="Say “Hook”, “Story”, “Brand” between parts — you can fix the text after."
            onText={(t) => {
              setText((x) => (x ? `${x}\n${t}` : t));
              update((p) => ({ ...p, script: { rawText: p.script?.rawText ?? "", source: "voice" } }));
            }}
          />
          {error && <ErrorBox>{error}</ErrorBox>}
          <Button onClick={split} disabled={!text.trim()} className="min-h-12">
            Split into segments →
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
          <ol className="space-y-3">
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
          <button className="text-sm text-zinc-400 underline" onClick={() => setEditing(true)}>
            Edit script text
          </button>
        </>
      )}

      {!editing && segments.length > 0 && (
        <div className="sticky bottom-0 -mx-4 mt-2 flex gap-2 border-t border-zinc-800 bg-zinc-950/95 px-4 pt-3 safe-bottom">
          <Button
            className="min-h-12 flex-1"
            onClick={() => {
              update((p) => ({ ...p, confirmed: true }));
              router.push(`/p/${id}/record`);
            }}
          >
            Record →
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
    <li className={`rounded-2xl border p-3 ${isBrand ? "border-amber-500/60 bg-amber-500/5" : "border-zinc-800 bg-zinc-900/70"}`}>
      <div className="flex items-center gap-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-sm font-bold">{index + 1}</span>
        <input
          value={seg.title}
          onChange={(e) => onTitle(e.target.value)}
          className="min-w-0 flex-1 bg-transparent text-lg font-semibold outline-none"
          aria-label="Segment title"
        />
        <button
          onClick={onBrand}
          className={`rounded-full px-2.5 py-1 text-xs ${isBrand ? "bg-amber-400 font-semibold text-zinc-950" : "bg-zinc-800 text-zinc-400"}`}
        >
          {isBrand ? "★ Brand segment" : "☆ Brand here"}
        </button>
      </div>
      {prose && (
        <button className="mt-1 text-left text-xs text-zinc-500" onClick={() => setShowText(!showText)}>
          {showText || prose.length <= 90 ? prose : `${prose.slice(0, 90)}… (show)`}
        </button>
      )}
      <ul className="mt-2 space-y-1.5">
        {pointers.map((p) => (
          <li key={p.id} className={`flex items-start gap-2 rounded-lg bg-zinc-950/60 px-2 py-1.5 text-sm ${p.required ? "" : "opacity-60"}`}>
            <span className={`mt-0.5 rounded px-1.5 text-[10px] ${p.matchMode === "exact" ? "bg-sky-500/20 text-sky-200" : "bg-violet-500/20 text-violet-200"}`}>
              {p.matchMode === "exact" ? KIND_LABEL[p.kind] : "point"}
            </span>
            <span className={`min-w-0 flex-1 ${p.matchMode === "exact" ? "font-mono" : ""}`}>{p.textRequired}</span>
            <button className="text-xs text-zinc-500" onClick={() => onToggleRequired(p.id)}>
              {p.required ? "must" : "optional"}
            </button>
            <button className="text-zinc-500" aria-label="remove" onClick={() => onRemove(p.id)}>
              ×
            </button>
          </li>
        ))}
        {!pointers.length && <li className="text-xs text-zinc-500">No pointers yet — add the points you must make here.</li>}
      </ul>
      <div className="mt-2 flex gap-2">
        <input
          value={adding}
          onChange={(e) => setAdding(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              onAdd(adding);
              setAdding("");
            }
          }}
          placeholder="+ add a pointer"
          className="min-h-10 min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2 text-sm"
        />
        <VoiceAdd onText={(t) => onAdd(t)} />
      </div>
      {isBrand && (
        <Link href={`/p/${projectId}/brief`} className="mt-2 block rounded-lg border border-amber-500/40 px-3 py-2 text-sm text-amber-200">
          {brandCount ? `✓ ${brandCount} brand must-says attached — edit brief →` : "+ Add the brand's brief (must-says & never-says) →"}
        </Link>
      )}
    </li>
  );
}

function VoiceAdd({ onText }: { onText: (t: string) => void }) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button className="min-h-10 rounded-lg bg-zinc-800 px-3 text-sm" onClick={() => setOpen(true)} aria-label="Add pointer by voice">
        🎙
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
