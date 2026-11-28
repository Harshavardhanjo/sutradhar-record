"use client";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { useProject } from "@/lib/store/local";

const STEPS = [
  { seg: "brief", label: "Brief" },
  { seg: "checklist", label: "Checklist" },
  { seg: "plan", label: "Plan" },
  { seg: "record", label: "Record" },
];
const SCRIPT_STEPS = [
  { seg: "script", label: "Script" },
  { seg: "brief", label: "Brand brief" },
  { seg: "checklist", label: "Must-says" },
  { seg: "record", label: "Record" },
];

export default function ProjectLayout({ children }: { children: React.ReactNode }) {
  const { project: id } = useParams<{ project: string }>();
  const path = usePathname();
  const { project } = useProject(id);
  if (path.endsWith("/record")) return <>{children}</>;
  const lastTake = project?.takes.filter((t) => !t.parentTakeId).sort((a, b) => b.idx - a.idx)[0];
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col safe-top lg:max-w-3xl">
      <header className="sticky top-0 z-10 border-b border-zinc-800 bg-zinc-950/95 px-4 py-3 backdrop-blur">
        <div className="flex items-center gap-3">
          <Link href="/" className="text-zinc-400" aria-label="Home">
            ←
          </Link>
          <p className="truncate font-semibold">{project?.title ?? "…"}</p>
        </div>
        <nav className="mt-2 flex gap-1 text-xs">
          {(project?.mode === "script" ? SCRIPT_STEPS : STEPS).map((s) => {
            const active = path.includes(`/${s.seg}`);
            return (
              <Link
                key={s.seg}
                href={`/p/${id}/${s.seg}`}
                className={`rounded-full px-3 py-1 ${active ? "bg-amber-400 text-zinc-950 font-semibold" : "bg-zinc-900 text-zinc-400"}`}
              >
                {s.label}
              </Link>
            );
          })}
          {lastTake && (
            <Link
              href={`/p/${id}/takes/${lastTake.id}`}
              className={`rounded-full px-3 py-1 ${path.includes("/takes/") ? "bg-amber-400 text-zinc-950 font-semibold" : "bg-zinc-900 text-zinc-400"}`}
            >
              Takes
            </Link>
          )}
        </nav>
      </header>
      <main className="flex flex-1 flex-col gap-4 px-4 py-4">{project === null ? <NotFound /> : children}</main>
    </div>
  );
}

function NotFound() {
  return (
    <div className="space-y-3 py-10 text-center">
      <p className="text-lg font-semibold">Project not found on this device</p>
      <p className="text-sm text-zinc-400">Projects are saved in this browser. Start a new one or try the demo.</p>
      <Link href="/" className="inline-block rounded-xl bg-amber-400 px-4 py-2 font-semibold text-zinc-950">
        Go home
      </Link>
    </div>
  );
}
