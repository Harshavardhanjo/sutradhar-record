"use client";
// N2: under each must-say line, how OnCue expects to hear it, plus "+ add how I say it".
// An added form must say the line's digits, digit for digit (checkSpokenForm), so "glow fifty" can't be added
// for GLOW15. Forms the project's language can't read (Tamil numbers in a Hinglish project) are listed apart.
import { useState } from "react";
import { Button } from "@/components/ui";
import { LANG_SHORT, type MatchLang } from "@/lib/match/lang";
import type { Confusion } from "@/lib/match/normalize";
import { checkSpokenForm, listeningFor } from "@/lib/match/teach";
import type { MustSayItem } from "@/lib/types";

export function ListeningFor({
  item,
  lang,
  confusions,
  onChange,
}: {
  item: MustSayItem;
  lang: MatchLang;
  confusions: Confusion[];
  onChange: (fn: (i: MustSayItem) => MustSayItem) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const { active, unused } = listeningFor(item, lang, confusions);
  const forbidden = item.matchMode === "forbidden";
  const semantic = item.matchMode === "semantic";
  const removable = new Set(item.spokenForms);
  const add = () => {
    const f = form.trim().replace(/\s+/g, " ");
    const why = checkSpokenForm(item, f, lang, confusions);
    if (why) return setErr(why);
    onChange((i) => ({ ...i, spokenForms: [...i.spokenForms, f] }));
    setForm("");
    setErr(null);
    setAdding(false);
  };
  const remove = (f: string) => onChange((i) => ({ ...i, spokenForms: i.spokenForms.filter((x) => x !== f) }));

  return (
    <div className="mt-2 space-y-1.5 rounded-xl bg-zinc-950/60 p-2 text-xs">
      {active.length > 0 && (
        <>
          <p className="text-zinc-500">{forbidden ? "OnCue warns if it hears" : semantic ? "Also counts (the AI judges the meaning)" : "OnCue listens for"}</p>
          <ul className="flex flex-wrap gap-1.5" aria-label={forbidden ? "Trigger phrases" : "Ways OnCue listens for this line"}>
            {active.map((f) => (
              <li key={f} className="inline-flex items-center gap-1 rounded-full border border-zinc-700 bg-zinc-900 px-2.5 py-0.5 text-sm text-zinc-100">
                {f}
                {removable.has(f) && (
                  <button aria-label={`Stop listening for ${f}`} className="text-zinc-500 hover:text-zinc-200" onClick={() => remove(f)}>
                    ×
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {unused.length > 0 && (
        <p className="text-zinc-500">
          Not used in {LANG_SHORT[lang]}: {unused.join(" · ")}
        </p>
      )}
      {adding ? (
        <div className="space-y-1.5">
          <div className="flex gap-2">
            <input
              autoFocus
              value={form}
              onChange={(e) => {
                setForm(e.target.value);
                setErr(null);
              }}
              onKeyDown={(e) => e.key === "Enter" && add()}
              placeholder={item.matchMode === "exact" ? `How you say ${item.textRequired}` : "How you say it"}
              className="min-h-10 min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2 text-sm text-zinc-100"
            />
            <Button variant="secondary" className="min-h-10 px-3" onClick={add} disabled={!form.trim()}>
              Add
            </Button>
            <Button
              variant="ghost"
              className="min-h-10 px-2"
              onClick={() => {
                setAdding(false);
                setErr(null);
                setForm("");
              }}
            >
              Cancel
            </Button>
          </div>
          {err && <p className="text-amber-200">{err}</p>}
          {!err && item.matchMode === "exact" && /\d/.test(item.textRequired) && (
            <p className="text-zinc-500">Numbers must match digit for digit: a way to say {item.textRequired} must still say its number.</p>
          )}
        </div>
      ) : (
        <button className="rounded-lg px-1 py-1 text-sky-300 hover:bg-zinc-800" onClick={() => setAdding(true)}>
          + add how I say it
        </button>
      )}
    </div>
  );
}
