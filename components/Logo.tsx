/** OnCue wordmark: a REC light in a sticker + the name in the display face. */
export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`flex items-center gap-2 ${className}`}>
      <span className="relative flex h-8 w-8 items-center justify-center rounded-full border-[3px] border-zinc-100 bg-zinc-900 shadow-[2px_2px_0_var(--nb-shadow)]" aria-hidden>
        <span className="h-3 w-3 animate-pulse rounded-full bg-red-500" />
      </span>
      <span className="font-display text-lg font-black tracking-tight">OnCue</span>
    </span>
  );
}
