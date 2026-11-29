"use client";
// N1: which language the creator speaks. It sets the speech-to-text hints and the matcher's language pack
// (number words, negators, cue words) for the project. Packs never mix.
import { LANG_SHORT, MATCH_LANGS, projectLang, type MatchLang } from "@/lib/match/lang";
import type { Project } from "@/lib/types";

const HELP: Record<MatchLang, string> = {
  en: "English only. Codes and prices are heard in English number words.",
  ta: "Tamil mixed with English. Numbers can be English or Tamil (irupathu = 20).",
  hi: "Hindi mixed with English. Numbers can be English or Hindi (pandrah = 15).",
};

export function LanguagePicker({ project, onChange }: { project: Project; onChange: (lang: MatchLang) => void }) {
  const lang = projectLang(project);
  const shot = project.takes.length > 0;
  return (
    <fieldset className="space-y-1.5 rounded-xl border border-zinc-800 p-3">
      <legend className="px-1 text-xs font-semibold uppercase tracking-wider text-zinc-500">I speak</legend>
      <div className="flex gap-1.5" role="radiogroup" aria-label="Language you speak">
        {MATCH_LANGS.map((l) => (
          <button
            key={l}
            role="radio"
            aria-checked={l === lang}
            onClick={() => l !== lang && onChange(l)}
            className={`min-h-10 flex-1 rounded-lg border px-2 text-sm font-semibold ${l === lang ? "border-zinc-100 bg-zinc-100 text-zinc-950" : "border-zinc-700 text-zinc-300 hover:bg-zinc-800"}`}
          >
            {LANG_SHORT[l]}
          </button>
        ))}
      </div>
      <p className="text-xs text-zinc-400">
        {HELP[lang]}
        {shot && " A change applies to your next takes; takes already shot keep their results."}
      </p>
    </fieldset>
  );
}
