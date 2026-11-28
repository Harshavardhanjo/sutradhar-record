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
  const steps = project?.mode === "script" ? SCRIPT_STEPS : STEPS;
  const tab = (href: string, label: string, active: boolean) => (
    <Link
      key={href}
      href={href}
      aria-current={active ? "page" : undefined}
      className={`-mb-px border-b-2 px-1 pb-2 pt-1 text-sm ${active ? "border-red-500 font-semibold text-zinc-100" : "border-transparent text-zinc-500 hover:text-zinc-300"}`}
    >
      {label}
    </Link>
  );
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col safe-top lg:max-w-3xl">
      <header className="sticky top-0 z-10 bg-zinc-950/95 px-4 pt-3 backdrop-blur">
        <div className="flex items-center gap-3 pb-2">
          <Link href="/" className="flex items-center gap-2 text-sm text-zinc-500 hover:text-zinc-300" aria-label="Home">
            <span className="inline-block h-2 w-2 rounded-full bg-red-500" aria-hidden />
            <span className="hidden sm:inline">OnCue</span>
          </Link>
          <span className="text-zinc-700">/</span>
          <p className="truncate font-semibold">{project?.title ?? ""}</p>
        </div>
        <nav className="flex gap-5 overflow-x-auto border-b border-zinc-800">
          {steps.map((s) => tab(`/p/${id}/${s.seg}`, s.label, path.includes(`/${s.seg}`)))}
          {lastTake && tab(`/p/${id}/takes/${lastTake.id}`, "Takes", path.includes("/takes/"))}
        </nav>
      </header>
      <main className="flex flex-1 flex-col gap-4 px-4 py-6">{project === null ? <NotFound /> : children}</main>
    </div>
  );
}

function NotFound() {
  return (
    <div className="space-y-3 py-10 text-center">
      <p className="text-lg font-semibold">Project not found on this device</p>
      <p className="text-sm text-zinc-400">Projects are saved in this browser. Start a new one or try the demo.</p>
      <Link href="/" className="inline-block rounded-md bg-zinc-100 px-4 py-2 font-medium text-zinc-900">
        Go to the start page
      </Link>
    </div>
  );
}
