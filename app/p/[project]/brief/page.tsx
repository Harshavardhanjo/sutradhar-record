"use client";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button, Card, ErrorBox, Spinner } from "@/components/ui";
import { VoiceInput } from "@/components/VoiceInput";
import { LanguagePicker } from "@/components/LanguagePicker";
import { projectLang, sttHint } from "@/lib/match/lang";
import { useProject } from "@/lib/store/local";
import { DEMO_BRIEF } from "@/lib/demo";
import type { MustSayItem } from "@/lib/types";

type Tab = "paste" | "upload" | "voice";

export default function BriefPage() {
  const { project: id } = useParams<{ project: string }>();
  const router = useRouter();
  const { project, update } = useProject(id);
  const [tab, setTab] = useState<Tab>("paste");
  const [text, setText] = useState("");
  const [source, setSource] = useState<Tab>("paste");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [t0, setT0] = useState(0);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (project?.brief?.rawText && !text) {
      setText(project.brief.rawText);
      setSource(project.brief.source);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id]);

  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => setElapsed(Math.round((Date.now() - t0) / 1000)), 500);
    return () => clearInterval(t);
  }, [busy, t0]);

  const upload = async (f: File) => {
    setError(null);
    setBusy("Reading file…");
    setT0(Date.now());
    try {
      const fd = new FormData();
      fd.append("file", f);
      const res = await fetch("/api/brief-parse", { method: "POST", body: fd });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      setText(j.text);
      setSource("upload");
      setTab("paste");
    } catch (e) {
      setError((e as Error).message || "Couldn't read that file.");
    } finally {
      setBusy(null);
    }
  };

  const extract = async () => {
    if (text.trim().length < 20) {
      setError("The brief looks too short — paste the full brief.");
      return;
    }
    setError(null);
    setBusy("Reading your brief and pulling out every must-say line…");
    setT0(Date.now());
    try {
      const res = await fetch("/api/brief", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ brief: text, language: projectLang(project) }) });
      const j = (await res.json()) as { title?: string; items?: MustSayItem[]; questions?: string[]; error?: string };
      if (!res.ok || !j.items) throw new Error(j.error ?? "Extraction failed");
      const scriptMode = project?.mode === "script";
      update((p) => {
        const brandSeg = p.beats.find((b) => b.isIntegration)?.id ?? p.beats[0]?.id;
        const briefItems = j.items!.map((i) =>
          scriptMode && !i.nonSpoken && i.matchMode !== "forbidden" ? { ...i, segmentId: brandSeg } : i,
        );
        return {
          ...p,
          title: scriptMode ? p.title : j.title || p.title,
          brief: { rawText: text, source: source === "voice" ? "voice" : source === "upload" ? "upload" : "paste" },
          // script mode: keep the creator's own pointers, replace only the brand's items
          items: scriptMode ? [...p.items.filter((i) => /^s\d+-/.test(i.id)), ...briefItems] : briefItems,
          questions: j.questions ?? [],
          confirmed: false,
        };
      });
      router.push(scriptMode ? `/p/${id}/script` : `/p/${id}/checklist`);
    } catch (e) {
      setError(`${(e as Error).message}. You can retry, or tap “Use sample brief” to see how it works.`);
    } finally {
      setBusy(null);
    }
  };

  if (project === undefined) return <Spinner />;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-bold">Brand brief</h1>
        <p className="text-sm text-zinc-400">
          Paste it, upload the PDF/DOCX, or just speak it. We&apos;ll pull out every line you must say
          {project?.mode === "script" ? " and put them in your brand segment." : "."}
        </p>
      </div>

      {project && <LanguagePicker project={project} onChange={(language) => update((p) => ({ ...p, language }))} />}

      <div className="grid grid-cols-3 gap-1 rounded-xl bg-zinc-900 p-1 text-sm">
        {(["paste", "upload", "voice"] as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`min-h-10 rounded-lg ${tab === t ? "bg-zinc-100 font-semibold text-zinc-950" : "text-zinc-400"}`}
          >
            {t === "paste" ? "Paste" : t === "upload" ? "Upload a file" : "Speak it"}
          </button>
        ))}
      </div>

      {tab === "upload" && (
        <Card className="space-y-3">
          <p className="text-sm text-zinc-300">PDF, DOCX or TXT. The text is extracted on our server and not stored unless you continue.</p>
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
          />
          <Button variant="secondary" className="w-full" onClick={() => fileRef.current?.click()}>
            Choose file
          </Button>
        </Card>
      )}

      {tab === "voice" && (
        <Card className="space-y-3">
          <p className="text-sm text-zinc-300">
            Just say what the brand asked for — e.g. <em>&ldquo;brand sonnanga NIMBU20 code sollanum, sugar-free nu mention pannanum…&rdquo;</em>
          </p>
          <VoiceInput
            label="Speak the brief"
            languageHint={sttHint(projectLang(project))}
            onText={(t) => {
              setText((prev) => (prev ? `${prev}\n${t}` : t));
              setSource("voice");
              setTab("paste");
            }}
            hint="You'll see the transcript and can fix it before we extract anything."
          />
        </Card>
      )}

      <textarea
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          if (source !== "voice" && source !== "upload") setSource("paste");
        }}
        placeholder="Paste the brand brief here…"
        className="min-h-56 w-full rounded-xl border border-zinc-800 bg-zinc-900 p-3 text-[15px] leading-relaxed text-zinc-100 outline-none focus:border-amber-400"
      />
      {source === "voice" && text && (
        <p className="text-xs text-amber-200">From your voice — check names and codes before continuing. Locks come from this text.</p>
      )}

      {error && <ErrorBox>{error}</ErrorBox>}
      {busy ? (
        <Card>
          <Spinner label={`${busy} ${elapsed ? `${elapsed}s` : ""}`} />
        </Card>
      ) : (
        <div className="flex flex-col gap-2">
          <Button onClick={extract} disabled={!text.trim()} className="min-h-12">
            Pull out the must-say lines
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setText(DEMO_BRIEF);
              setSource("paste");
            }}
          >
            Use sample brief (NimbuFresh)
          </Button>
        </div>
      )}
    </div>
  );
}
