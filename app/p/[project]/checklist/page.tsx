"use client";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { nanoid } from "nanoid";
import { Button, Card, Disclaimer, KIND_LABEL, Spinner } from "@/components/ui";
import { VoiceInput } from "@/components/VoiceInput";
import { setLocalOnly, useLocalOnly, useProject } from "@/lib/store/local";
import { EXACT_KINDS, ITEM_KINDS, type ItemKind, type MustSayItem } from "@/lib/types";

const ORDER: ItemKind[] = [
  "brand_name",
  "product_name",
  "promo_code",
  "price_offer",
  "url",
  "talking_point",
  "cta",
  "disclosure",
  "qualification",
  "forbidden_claim",
];

function modeFor(kind: ItemKind): MustSayItem["matchMode"] {
  return kind === "forbidden_claim" ? "forbidden" : EXACT_KINDS.includes(kind) ? "exact" : "semantic";
}

export default function ChecklistPage() {
  const { project: id } = useParams<{ project: string }>();
  const router = useRouter();
  const { project, update } = useProject(id);
  const [adding, setAdding] = useState(false);
  const [newText, setNewText] = useState("");
  const [newKind, setNewKind] = useState<ItemKind>("talking_point");

  if (!project) return <Spinner />;
  if (!project.items.length)
    return (
      <Card className="space-y-3 text-center">
        <p>No checklist yet.</p>
        <Button onClick={() => router.push(`/p/${id}/brief`)}>Add a brief</Button>
      </Card>
    );

  const setItem = (itemId: string, fn: (i: MustSayItem) => MustSayItem) =>
    update((p) => ({ ...p, items: p.items.map((i) => (i.id === itemId ? fn(i) : i)), confirmed: false }));
  const removeItem = (itemId: string) => update((p) => ({ ...p, items: p.items.filter((i) => i.id !== itemId) }));
  const addItem = (text: string, kind: ItemKind) => {
    if (!text.trim()) return;
    const item: MustSayItem = {
      id: nanoid(8),
      kind,
      textRequired: text.trim(),
      matchMode: modeFor(kind),
      spokenForms: [],
      aliases: [],
      required: kind !== "forbidden_claim",
      sourceQuote: "",
    };
    update((p) => ({ ...p, items: [...p.items, item] }));
    setNewText("");
    setAdding(false);
  };

  const groups = ORDER.map((k) => ({ kind: k, items: project.items.filter((i) => i.kind === k) })).filter((g) => g.items.length);
  const required = project.items.filter((i) => i.required && i.matchMode !== "forbidden" && !i.nonSpoken).length;
  const forbidden = project.items.filter((i) => i.matchMode === "forbidden").length;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-bold">Checklist</h1>
        <p className="text-sm text-zinc-400">
          {required} lines to say and {forbidden} the brand ruled out. Every line is quoted from your brief — check it, fix it, then tap{" "}
          <b>Looks right</b>.
        </p>
      </div>

      {project.questions && project.questions.length > 0 && (
        <Card className="space-y-1 border-amber-500/40 bg-amber-500/10">
          <p className="text-sm font-semibold text-amber-200">Not clear in the brief:</p>
          {project.questions.map((q, i) => (
            <p key={i} className="text-sm text-amber-100">
              • {q}
            </p>
          ))}
        </Card>
      )}

      {groups.map((g) => (
        <section key={g.kind} className="space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">{KIND_LABEL[g.kind]}</h2>
          {g.items.map((i) => (
            <ItemCard key={i.id} item={i} onChange={(fn) => setItem(i.id, fn)} onRemove={() => removeItem(i.id)} />
          ))}
        </section>
      ))}

      {adding ? (
        <Card className="space-y-3">
          <select
            value={newKind}
            onChange={(e) => setNewKind(e.target.value as ItemKind)}
            className="min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3"
          >
            {ITEM_KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
          <input
            value={newText}
            onChange={(e) => setNewText(e.target.value)}
            placeholder="What must be said? e.g. FRESH10"
            className="min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3"
          />
          <VoiceInput compact label="Say it instead" onText={(t) => setNewText(t)} />
          <div className="flex gap-2">
            <Button className="flex-1" onClick={() => addItem(newText, newKind)} disabled={!newText.trim()}>
              Add
            </Button>
            <Button variant="ghost" onClick={() => setAdding(false)}>
              Cancel
            </Button>
          </div>
        </Card>
      ) : (
        <Button variant="secondary" onClick={() => setAdding(true)}>
          + Add a line (type or speak)
        </Button>
      )}

      <ConfusionEditor
        confusions={project.confusions}
        onChange={(confusions) => update((p) => ({ ...p, confusions }))}
      />

      <DeviceOnlySwitch projectId={project.id} />

      <Disclaimer />

      <div className="sticky bottom-0 -mx-4 mt-2 flex gap-2 border-t border-zinc-800 bg-zinc-950/95 px-4 pt-3 safe-bottom">
        <Button
          className="min-h-12 flex-1"
          onClick={() => {
            update((p) => ({ ...p, confirmed: true }));
            router.push(`/p/${id}/plan`);
          }}
        >
          Looks right ✓
        </Button>
        <Button
          variant="secondary"
          className="min-h-12"
          onClick={() => {
            update((p) => ({ ...p, confirmed: true }));
            router.push(`/p/${id}/record`);
          }}
        >
          Record now
        </Button>
      </div>
    </div>
  );
}

function ItemCard({ item, onChange, onRemove }: { item: MustSayItem; onChange: (fn: (i: MustSayItem) => MustSayItem) => void; onRemove: () => void }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.textRequired);
  const [form, setForm] = useState("");
  const forbidden = item.matchMode === "forbidden";
  const badge = forbidden ? "Never say" : item.matchMode === "exact" ? "Exact" : "Meaning";
  return (
    <div
      className={`rounded-2xl border p-3 ${forbidden ? "border-red-500/40 bg-red-500/5" : "border-zinc-800 bg-zinc-900/70"} ${!item.required && !forbidden ? "opacity-70" : ""}`}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {editing ? (
            <div className="flex gap-2">
              <input value={draft} onChange={(e) => setDraft(e.target.value)} className="min-h-10 flex-1 rounded-lg border border-zinc-700 bg-zinc-800 px-2" />
              <Button
                className="min-h-10 px-3"
                onClick={() => {
                  onChange((i) => ({ ...i, textRequired: draft.trim() || i.textRequired }));
                  setEditing(false);
                }}
              >
                Save
              </Button>
            </div>
          ) : (
            <p className={`font-semibold ${item.matchMode === "exact" ? "font-mono" : ""}`}>{item.textRequired}</p>
          )}
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
            <span
              className={`rounded-full px-2 py-0.5 ${forbidden ? "bg-red-500/20 text-red-200" : item.matchMode === "exact" ? "bg-sky-500/20 text-sky-200" : "bg-violet-500/20 text-violet-200"}`}
            >
              {badge}
            </span>
            {item.placement && item.placement.rule !== "anywhere" && (
              <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-zinc-300">
                {item.placement.rule === "in_integration_beat"
                  ? `in integration${item.placement.value === "start" ? " (start)" : ""}`
                  : item.placement.rule === "first_n_seconds"
                    ? `first ${item.placement.value}s`
                    : `before ${item.placement.value}`}
              </span>
            )}
            {item.helper && <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-amber-200">ASCI helper</span>}
            {item.nonSpoken && <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-zinc-300">on-screen, not spoken</span>}
            {!item.required && !forbidden && <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-zinc-400">optional</span>}
          </div>
          {item.sourceQuote && <p className="mt-1.5 text-xs text-zinc-500">Brief: &ldquo;{item.sourceQuote}&rdquo;</p>}
          {!item.sourceQuote && !item.helper && <p className="mt-1.5 text-xs text-zinc-500">Added by you</p>}
          {item.question && <p className="mt-1 text-xs text-amber-200">❓ {item.question}</p>}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-1 text-xs">
        {item.matchMode !== "semantic" || item.spokenForms.length ? (
          <button className="rounded-lg px-2 py-1.5 text-sky-300 hover:bg-zinc-800" onClick={() => setOpen(!open)}>
            {open ? "▾" : "▸"} {forbidden ? "Trigger phrases" : "How you might say it"} ({item.spokenForms.length})
          </button>
        ) : null}
        <button className="rounded-lg px-2 py-1.5 text-zinc-400 hover:bg-zinc-800" onClick={() => setEditing(!editing)}>
          Edit
        </button>
        {!forbidden && (
          <button className="rounded-lg px-2 py-1.5 text-zinc-400 hover:bg-zinc-800" onClick={() => onChange((i) => ({ ...i, required: !i.required }))}>
            {item.required ? "Mark optional" : "Mark required"}
          </button>
        )}
        <button className="rounded-lg px-2 py-1.5 text-red-300 hover:bg-zinc-800" onClick={onRemove}>
          Delete
        </button>
      </div>
      {open && (
        <div className="mt-2 space-y-2 rounded-xl bg-zinc-950/60 p-2">
          <div className="flex flex-wrap gap-1.5">
            {item.spokenForms.map((f) => (
              <span key={f} className="inline-flex items-center gap-1 rounded-full bg-zinc-800 px-2.5 py-1 text-sm">
                &ldquo;{f}&rdquo;
                <button
                  aria-label="remove"
                  className="text-zinc-500"
                  onClick={() => onChange((i) => ({ ...i, spokenForms: i.spokenForms.filter((x) => x !== f) }))}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              value={form}
              onChange={(e) => setForm(e.target.value)}
              placeholder="Add how you'd say it…"
              className="min-h-10 flex-1 rounded-lg border border-zinc-700 bg-zinc-800 px-2 text-sm"
            />
            <Button
              variant="secondary"
              className="min-h-10 px-3"
              onClick={() => {
                if (form.trim()) onChange((i) => ({ ...i, spokenForms: [...i.spokenForms, form.trim()] }));
                setForm("");
              }}
            >
              Add
            </Button>
          </div>
          {item.kind === "promo_code" && <p className="text-xs text-zinc-500">Digits must match exactly — &ldquo;nimbu thirty&rdquo; will never tick NIMBU20.</p>}
        </div>
      )}
    </div>
  );
}

/** H2: sync is on by default; the creator can keep a project on this device only. */
function DeviceOnlySwitch({ projectId }: { projectId: string }) {
  const on = useLocalOnly(projectId);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  const toggle = async () => {
    setBusy(true);
    setErr(false);
    const ok = await setLocalOnly(projectId, !on);
    setErr(!ok);
    setBusy(false);
  };
  return (
    <div className="space-y-1 rounded-xl border border-zinc-800 p-3 text-sm">
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-1" checked={on} onChange={toggle} disabled={busy} />
        <span>
          <b>Keep this project on this device only</b>
          <span className="block text-xs text-zinc-400">
            {on
              ? "Your brief, checklist and transcripts are no longer saved on our server. Lines are still checked live by AI (Anthropic's Claude) while you record. Share proof still uploads that take's results when you tap it."
              : "Now: your brief, checklist and transcripts are saved on our server and checked by AI (Anthropic's Claude). Video always stays on this device."}
          </span>
        </span>
      </label>
      {err && <p className="text-xs text-red-300">Switched on, but we couldn&apos;t delete the copy already on our server. Check your connection, then switch it off and on again.</p>}
    </div>
  );
}

function ConfusionEditor({ confusions, onChange }: { confusions: { heard: string; canonical: string }[]; onChange: (c: { heard: string; canonical: string }[]) => void }) {
  const [open, setOpen] = useState(false);
  const [heard, setHeard] = useState("");
  const [canonical, setCanonical] = useState("");
  return (
    <div className="rounded-xl border border-zinc-800 p-3">
      <button className="text-sm text-zinc-400" onClick={() => setOpen(!open)}>
        {open ? "▾" : "▸"} Mishearing fixes ({confusions.length})
      </button>
      {open && (
        <div className="mt-2 space-y-2 text-sm">
          <p className="text-xs text-zinc-500">If the transcript keeps writing your brand wrong (e.g. &ldquo;nimbo&rdquo; for &ldquo;nimbu&rdquo;), add it here.</p>
          {confusions.map((c, idx) => (
            <div key={idx} className="flex items-center justify-between rounded-lg bg-zinc-900 px-2 py-1">
              <span>
                &ldquo;{c.heard}&rdquo; means &ldquo;{c.canonical}&rdquo;
              </span>
              <button className="text-red-300" onClick={() => onChange(confusions.filter((_, i) => i !== idx))}>
                ×
              </button>
            </div>
          ))}
          <div className="flex gap-2">
            <input value={heard} onChange={(e) => setHeard(e.target.value)} placeholder="heard" className="min-h-10 w-1/3 flex-1 rounded-lg border border-zinc-700 bg-zinc-800 px-2" />
            <input value={canonical} onChange={(e) => setCanonical(e.target.value)} placeholder="means" className="min-h-10 w-1/3 flex-1 rounded-lg border border-zinc-700 bg-zinc-800 px-2" />
            <Button
              variant="secondary"
              className="min-h-10 px-3"
              onClick={() => {
                if (heard.trim() && canonical.trim()) onChange([...confusions, { heard: heard.trim(), canonical: canonical.trim() }]);
                setHeard("");
                setCanonical("");
              }}
            >
              Add
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
