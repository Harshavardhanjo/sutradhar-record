"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Card, Disclaimer, ErrorBox, KIND_LABEL, Spinner, StatusIcon } from "@/components/ui";
import { Timeline } from "@/components/Timeline";
import { EditorMarkerButtons, KeepTakeControl } from "@/components/PartTakeExport";
import { ISaidIt } from "@/components/ISaidIt";
import { audioKey, deleteMedia, deleteTakeOnServer, getMedia, useLocalOnly, useProject, useSaveError, videoKey, writeHeaders } from "@/lib/store/local";
import { combinedCoverage, pickupsOf } from "@/lib/report";
import { cutList, decodeBlob, download, itemsForSnippets, markersCsv, wavSnippet } from "@/lib/exports";
import { fmtMs, segmentText } from "@/lib/match/transcript";
import { missingAtStop } from "@/lib/match/engine";
import { wsNorm } from "@/lib/match/normalize";
import { keepTake } from "@/lib/takes";
import type { Coverage, Take } from "@/lib/types";

export default function TakePage() {
  const { project: id, take: takeId } = useParams<{ project: string; take: string }>();
  const router = useRouter();
  const { project: fullProject, update } = useProject(id);
  // A part take is judged only against its own part's points (plus anything the brand ruled out).
  const project = useMemo(() => {
    const t = fullProject?.takes.find((x) => x.id === takeId);
    const pid = t?.partId ?? (t?.parentTakeId ? fullProject?.takes.find((x) => x.id === t.parentTakeId)?.partId : undefined);
    if (!fullProject || !pid) return fullProject;
    return { ...fullProject, items: fullProject.items.filter((i) => i.segmentId === pid || i.matchMode === "forbidden") };
  }, [fullProject, takeId]);
  // undefined while loading, null when this device has no recording for the take
  const [mediaUrl, setMediaUrl] = useState<{ url: string; video: boolean } | null | undefined>(undefined);
  const [sharing, setSharing] = useState(false);
  const [shareErr, setShareErr] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [askShare, setAskShare] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteErr, setDeleteErr] = useState(false);
  const saveError = useSaveError();
  const localOnly = useLocalOnly(id);
  const player = useRef<HTMLVideoElement & HTMLAudioElement>(null);

  const take = project?.takes.find((t) => t.id === takeId);
  const main: Take | undefined = take?.parentTakeId ? project?.takes.find((t) => t.id === take.parentTakeId) : take;

  const mainId = main?.id;
  const mainHasVideo = main?.hasVideo;
  useEffect(() => {
    if (!mainId) return;
    let url: string | null = null;
    (async () => {
      const v = mainHasVideo ? await getMedia(videoKey(mainId)) : null;
      const a = v ? null : await getMedia(audioKey(mainId));
      const b = v ?? a;
      if (b) {
        url = URL.createObjectURL(b);
        setMediaUrl({ url, video: !!v });
      } else setMediaUrl(null);
    })().catch(() => setMediaUrl(null));
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [mainId, mainHasVideo]);

  const comb = useMemo(() => (project && main ? combinedCoverage(project, main) : {}), [project, main]);

  if (project === undefined) return <Spinner />;
  if (!project || !main)
    return (
      <Card className="text-center">
        Take not found. <Link className="underline" href={`/p/${id}/record`}>Record one</Link>
      </Card>
    );

  const pickups = pickupsOf(project, main.id);
  const ownCov: Coverage = Object.fromEntries(Object.entries(comb).filter(([, c]) => !c.fromPickup));
  const { missing, forbidden } = missingAtStop(project.items, comb);
  const seek = (ms: number) => {
    if (player.current) {
      player.current.currentTime = Math.max(0, ms / 1000 - 1);
      player.current.play().catch(() => {});
    }
  };
  const mainTakes = project.takes.filter((t) => !t.parentTakeId && t.partId === main.partId).sort((a, b) => a.idx - b.idx);
  const partTitle = main.partId ? project.beats.find((b) => b.id === main.partId)?.title : undefined;

  const share = async () => {
    setSharing(true);
    setShareErr(null);
    try {
      const fd = new FormData();
      fd.append("project", JSON.stringify(project));
      fd.append("takeId", main.id);
      if (localOnly) fd.append("localOnly", "1");
      if (consent) {
        // decode each recording once, then cut all clips from it
        const decoded = new Map<string, AudioBuffer | null>();
        for (const s of itemsForSnippets(project, main)) {
          if (!decoded.has(s.takeId)) {
            const blob = await getMedia(audioKey(s.takeId));
            decoded.set(s.takeId, blob ? await decodeBlob(blob) : null);
          }
          const audio = decoded.get(s.takeId);
          if (!audio) continue;
          const wav = await wavSnippet(audio, s.startMs, 5000);
          if (wav) fd.append(`snippet_${s.item.id}`, wav, `${s.item.id}.wav`);
        }
      }
      const res = await fetch("/api/share", { method: "POST", body: fd, headers: writeHeaders() });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      update((p) => ({ ...p, shareSlug: j.slug }));
      router.push(`/share/${j.slug}`);
    } catch (e) {
      setShareErr((e as Error).message || "Couldn't create the share link.");
    } finally {
      setSharing(false);
    }
  };

  // Server copy first (take, pickups, proof pages, snippets: H1), then this device.
  // `localOnly` is the fallback when the server can't be reached; the next sync deletes the server copy.
  const deleteTake = async (t: Take, localOnly = false) => {
    setDeleting(true);
    if (!localOnly && !(await deleteTakeOnServer(project.id, t.id))) {
      setDeleting(false);
      setDeleteErr(true);
      return;
    }
    await deleteMedia(videoKey(t.id));
    await deleteMedia(audioKey(t.id));
    for (const p of pickupsOf(project, t.id)) {
      await deleteMedia(audioKey(p.id));
      await deleteMedia(videoKey(p.id));
    }
    update((p) => ({ ...p, takes: p.takes.filter((x) => x.id !== t.id && x.parentTakeId !== t.id) }));
    router.push(`/p/${id}/record`);
  };

  // transcript with highlighted evidence
  const quotes = project.items
    .map((i) => ({ i, c: ownCov[i.id] }))
    .filter(({ c }) => c?.evidenceQuote)
    .map(({ i, c }) => ({ q: wsNorm(c!.evidenceQuote!), status: c!.status, label: i.textRequired }));

  return (
    <div className="flex flex-col gap-4">
      {mainTakes.length > 1 && (
        <div className="flex gap-1 overflow-x-auto text-xs">
          {mainTakes.map((t) => (
            <Link key={t.id} href={`/p/${id}/takes/${t.id}`} className={`rounded-full px-3 py-1 ${t.id === main.id ? "bg-zinc-200 text-zinc-900" : "bg-zinc-800 text-zinc-300"}`}>
              Take {t.idx}
              {t.keep ? " ✓" : ""}
            </Link>
          ))}
        </div>
      )}
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-xl font-bold">{partTitle ? `${partTitle} · take ${main.idx}` : `Take ${main.idx}`}</h1>
          <p className="text-xs text-zinc-500">
            {fmtMs(main.durationMs)} long, recorded {new Date(main.startedAt).toLocaleString()}.
            {pickups.length ? ` ${pickups.length} pickup${pickups.length > 1 ? "s" : ""}.` : ""}
          </p>
        </div>
        {missing.length === 0 ? (
          <span className="text-sm font-semibold text-emerald-400">✓ Every line covered</span>
        ) : (
          <span className="text-sm font-semibold text-red-400">{missing.length} not said</span>
        )}
      </div>
      {/* keep this take for its part (N4): written with the take, like the record screen's "Keep this take anyway" */}
      <KeepTakeControl project={fullProject ?? project} take={main} onKeep={() => update((p) => keepTake(p, main.id))} />
      {main.markedDoneAnyway && missing.length > 0 && <p className="text-xs text-amber-300">Marked done anyway by you.</p>}

      {saveError && <ErrorBox>{saveError}</ErrorBox>}
      {mediaUrl ? (
        mediaUrl.video ? (
          <video ref={player} src={mediaUrl.url} controls playsInline className="w-full rounded-xl bg-black" />
        ) : (
          <audio ref={player} src={mediaUrl.url} controls className="w-full" />
        )
      ) : mediaUrl === null ? (
        <p className="text-xs text-zinc-500">
          {main.hasVideo || main.hasAudio
            ? "The recording isn't on this device. Video and audio are kept only on the device the take was recorded on."
            : "The recording was not saved on this device (the browser's storage may have been full). The transcript and checks below are still here."}
        </p>
      ) : null}

      <Timeline
        durationMs={main.durationMs ?? 0}
        items={project.items}
        coverage={ownCov}
        brandSpan={main.brandSpan}
        beats={project.beats}
        beatEvents={main.beatEvents}
        onSeek={seek}
      />
      {main.brandSpan && (main.durationMs ?? 0) >= 0 && (
        <p className="text-xs text-amber-200/80">If the final video is 2 minutes or longer, the disclosure label must stay on screen for the whole brand section.</p>
      )}

      <ul className="divide-y divide-zinc-800 border-y border-zinc-800 bg-zinc-900">
        {project.items
          .filter((i) => !(i.matchMode === "forbidden" && comb[i.id]?.status !== "forbidden"))
          .map((i) => {
            const c = comb[i.id];
            return (
              <li key={i.id} className="space-y-1 px-4 py-3">
                <div className="flex items-start gap-2">
                  {i.nonSpoken ? (
                    <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-zinc-600 text-xs text-zinc-400">▢</span>
                  ) : (
                    <StatusIcon status={c?.status ?? "missing"} />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{i.textRequired}</p>
                    <p className="text-xs text-zinc-400">
                      {i.segmentId && project.beats.find((b) => b.id === i.segmentId) ? `${project.beats.find((b) => b.id === i.segmentId)!.title}: ` : ""}
                      {i.segmentId && i.kind === "talking_point" ? "Pointer" : KIND_LABEL[i.kind]}
                      {!i.required && i.matchMode !== "forbidden" ? ", optional" : ""}
                    </p>
                    {i.nonSpoken ? (
                      <p className="text-sm text-zinc-400">On-screen — check in the edit (brand section above).</p>
                    ) : c?.evidenceQuote ? (
                      <button className="mt-1 text-left font-script text-[15px] text-zinc-200" onClick={() => !c.fromPickup && c.startMs !== undefined && seek(c.startMs)}>
                        &ldquo;{c.evidenceQuote}&rdquo;{" "}
                        <span className="text-xs text-sky-300">{c.fromPickup ? "in pickup" : `@ ${fmtMs(c.startMs)}`}</span>
                      </button>
                    ) : (
                      <p className="text-sm text-zinc-500">Not heard.</p>
                    )}
                    {c?.reason && <p className="text-xs text-amber-200">{c.reason}</p>}
                    {c?.status === "maybe" && fullProject && <ISaidIt project={fullProject} item={i} coverage={c} update={update} />}
                  </div>
                </div>
              </li>
            );
          })}
      </ul>

      {forbidden.length > 0 && <ErrorBox>{forbidden.length === 1 ? "One line the brand ruled out was" : `${forbidden.length} lines the brand ruled out were`} spoken. Cut them in the edit (see markers).</ErrorBox>}

      <div className="grid grid-cols-2 gap-2">
        {missing.length > 0 && (
          <Button className="col-span-2" onClick={() => router.push(`/p/${id}/record?pickup=${main.id}`)}>
            Record a pickup for {missing.length === 1 ? "the missing line" : `${missing.length} missing lines`}
          </Button>
        )}
        <Button variant="secondary" onClick={() => download(`take${main.idx}-markers.csv`, markersCsv(project, main), "text/csv;charset=utf-8")}>
          Download markers (CSV)
        </Button>
        <Button variant="secondary" onClick={() => download(`take${main.idx}-cutlist.txt`, cutList(project, main))}>
          Download cut list
        </Button>
        <Button className="col-span-2" variant="secondary" onClick={() => setAskShare(true)} disabled={sharing}>
          Share proof with the brand
        </Button>
      </div>

      {main.partId && <EditorMarkerButtons project={fullProject ?? project} fallback={main} />}

      {askShare && (
        <Card className="space-y-3">
          <p className="text-sm font-semibold">Create a proof-of-delivery link</p>
          <p className="text-sm text-zinc-400">
            The page lists each required line, the timestamp and the exact words heard. Anyone with the link can view it. Video is never uploaded.
          </p>
          {localOnly && (
            <p className="text-sm text-amber-200">
              This project is set to stay on this device. Creating a link uploads this take&apos;s checklist results and quotes (and the clips, if you tick
              the box) to our server, because the brand&apos;s page needs them. Nothing else is synced.
            </p>
          )}
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1" />
            Also upload a 5-second audio clip for each line (so the brand can hear it).
          </label>
          {shareErr && <ErrorBox>{shareErr}</ErrorBox>}
          <div className="flex gap-2">
            <Button className="flex-1" onClick={share} disabled={sharing}>
              {sharing ? "Creating…" : "Create link"}
            </Button>
            <Button variant="ghost" onClick={() => setAskShare(false)}>
              Cancel
            </Button>
          </div>
        </Card>
      )}
      {project.shareSlug && (
        <Link href={`/share/${project.shareSlug}`} className="text-sm text-sky-300 underline">
          Open the last proof page you shared
        </Link>
      )}

      <details className="rounded-xl border border-zinc-800 p-3">
        <summary className="cursor-pointer text-sm text-zinc-300">Transcript</summary>
        <div className="mt-2 space-y-2 text-sm leading-relaxed text-zinc-300">
          {main.segments.map((s) => (
            <p key={s.id}>
              <span className="mr-2 font-mono text-xs text-zinc-500">{fmtMs(s.startMs)}</span>
              <Highlighted text={segmentText(s)} quotes={quotes} />
            </p>
          ))}
          {!main.segments.length && <p className="text-zinc-500">No speech was transcribed.</p>}
          {pickups.map((p) => (
            <div key={p.id} className="border-t border-zinc-800 pt-2">
              <p className="text-xs text-zinc-500">Pickup {p.idx}</p>
              <p>{p.segments.map(segmentText).join(" ")}</p>
            </div>
          ))}
        </div>
      </details>

      <div className="flex items-center justify-between pt-2">
        {confirmDelete ? (
          <div className="flex items-center gap-2 text-sm">
            <span>Delete take {main.idx}, its media and any proof page shared from it?</span>
            <Button variant="danger" className="min-h-9 px-3" onClick={() => deleteTake(main)} disabled={deleting}>
              {deleting ? "Deleting…" : "Delete"}
            </Button>
            <Button variant="ghost" className="min-h-9 px-3" onClick={() => setConfirmDelete(false)}>
              No
            </Button>
          </div>
        ) : (
          <button className="text-sm text-red-300" onClick={() => setConfirmDelete(true)}>
            Delete this take
          </button>
        )}
        <Link href={`/p/${id}/record`} className="text-sm text-zinc-300 underline">
          New take
        </Link>
      </div>
      {deleteErr && (
        <ErrorBox>
          Couldn&apos;t delete the copy on our server (no connection?). Try again, or{" "}
          <button className="underline" onClick={() => deleteTake(main, true)}>
            delete it on this device now
          </button>
          ; the server copy is then removed the next time this project syncs.
        </ErrorBox>
      )}
      <Disclaimer />
    </div>
  );
}

function Highlighted({ text, quotes }: { text: string; quotes: { q: string; status: string; label: string }[] }) {
  const t = wsNorm(text);
  const ranges: { s: number; e: number; status: string; label: string }[] = [];
  for (const q of quotes) {
    const at = t.indexOf(q.q);
    if (at >= 0) ranges.push({ s: at, e: at + q.q.length, status: q.status, label: q.label });
  }
  ranges.sort((a, b) => a.s - b.s);
  const parts: React.ReactNode[] = [];
  let pos = 0;
  ranges.forEach((r, k) => {
    if (r.s < pos) return;
    parts.push(t.slice(pos, r.s));
    const cls = r.status === "said" ? "bg-emerald-500/25" : r.status === "forbidden" ? "bg-red-500/30" : "bg-amber-500/25";
    parts.push(
      <mark key={k} className={`rounded px-0.5 text-zinc-100 ${cls}`} title={r.label}>
        {t.slice(r.s, r.e)}
      </mark>,
    );
    pos = r.e;
  });
  parts.push(t.slice(pos));
  return <>{parts}</>;
}
