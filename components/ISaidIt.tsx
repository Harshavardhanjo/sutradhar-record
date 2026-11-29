"use client";
// N3 "I said it": on a ? name line after a take, one tap shows what was heard and what it should have been
// ("heard: glow lap → GlowLab"). Confirming adds the pair to the project's mishearing fixes and to the
// speech-to-text keyterms. It never changes this take (no false "done"): only later takes hear it right.
// Never offered for codes, prices or links, or when a number is involved (teachSuggestion).
import { useState } from "react";
import { Button } from "@/components/ui";
import { applyTeach, teachSuggestion } from "@/lib/match/teach";
import { projectLang } from "@/lib/match/lang";
import type { ItemCoverage, MustSayItem, Project } from "@/lib/types";

const EXACT_ONLY = new Set(["promo_code", "price_offer", "url"]);

export function ISaidIt({
  project,
  item,
  coverage,
  update,
}: {
  project: Project;
  item: MustSayItem;
  coverage: ItemCoverage | undefined;
  update: (fn: (p: Project) => Project) => void;
}) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const t = teachSuggestion(item, coverage, projectLang(project), project.confusions, project.items);
  if (done) return <p className="text-xs text-emerald-300">Got it. Your next takes will hear &ldquo;{done}&rdquo; as {item.textRequired}. This take stays as it was.</p>;
  if (!t) {
    if (coverage?.status === "maybe" && EXACT_ONLY.has(item.kind))
      return <p className="text-xs text-zinc-500">Codes, prices and links must be heard exactly, so OnCue can&apos;t be taught this one. Record a pickup to fix it.</p>;
    return null;
  }
  if (!open)
    return (
      <button className="rounded-lg px-1 py-1 text-xs font-semibold text-sky-300 hover:bg-zinc-800" onClick={() => setOpen(true)}>
        I said it
      </button>
    );
  return (
    <div className="space-y-1.5 rounded-xl bg-zinc-950/60 p-2 text-xs">
      <p className="text-sm text-zinc-200">
        heard: <span className="font-script">&ldquo;{t.heard}&rdquo;</span> → <b>{t.canonical}</b>
      </p>
      <p className="text-zinc-400">Teach OnCue that you say it this way? This take keeps its ?; your next takes will hear it right.</p>
      <div className="flex gap-2">
        <Button
          variant="secondary"
          className="min-h-10 px-3"
          onClick={() => {
            update((p) => applyTeach(p, t));
            setDone(t.heard);
          }}
        >
          Yes, I said {t.canonical}
        </Button>
        <Button variant="ghost" className="min-h-10 px-2" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
