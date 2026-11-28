/** OnCue wordmark: a tally light + name. */
export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`flex items-center gap-2 text-[17px] font-semibold tracking-tight ${className}`}>
      <span className="relative flex h-5 w-5 items-center justify-center rounded-full border-2 border-red-500" aria-hidden>
        <span className="h-2 w-2 rounded-full bg-red-500" />
      </span>
      OnCue
    </span>
  );
}
