"use client";
import type { ItemStatus, MustSayItem } from "@/lib/types";
import Link from "next/link";
import { IconCheck } from "@/components/Icons";
import type { ReactNode } from "react";

// Pen marks: ballpoint tick = said, pencil ? = unclear, empty ring = not yet, red = forbidden.
export const STATUS_META: Record<ItemStatus, { icon: string; label: string; cls: string; chip: string }> = {
  said: { icon: "✓", label: "said", cls: "text-emerald-400", chip: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300" },
  maybe: { icon: "?", label: "unclear", cls: "text-amber-300", chip: "border-amber-500/70 bg-amber-400/40 text-amber-100" },
  missing: { icon: "", label: "not said yet", cls: "text-zinc-500", chip: "border-zinc-700 bg-zinc-900 text-zinc-300" },
  forbidden: { icon: "!", label: "forbidden line said", cls: "text-red-400", chip: "border-red-500/60 bg-red-500/10 text-red-300" },
};

export const KIND_LABEL: Record<string, string> = {
  promo_code: "Promo code",
  url: "Link",
  brand_name: "Brand name",
  product_name: "Product",
  price_offer: "Price or offer",
  talking_point: "Point",
  cta: "Call to action",
  disclosure: "Disclosure",
  qualification: "Qualification",
  forbidden_claim: "Never say",
};

export function shortLabel(i: MustSayItem) {
  if (i.short) return i.short;
  if (i.kind === "promo_code" || i.kind === "url" || i.kind === "brand_name" || i.kind === "product_name") return i.textRequired;
  const t = i.textRequired.replace(/^["']|["']$/g, "");
  return t.length > 34 ? `${t.slice(0, 32)}…` : t;
}

/** A pen mark in a ring. "missing" is an empty ring: not said yet, not an error. */
export function StatusIcon({ status, className = "" }: { status: ItemStatus; className?: string }) {
  const m = STATUS_META[status];
  const ring =
    status === "said"
      ? "border-emerald-400 text-emerald-400"
      : status === "maybe"
        ? "border-amber-400 bg-amber-400 text-zinc-950"
        : status === "forbidden"
          ? "border-red-500 bg-red-500 text-white"
          : "border-zinc-600 text-transparent";
  return (
    <span
      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-[13px] font-bold leading-none ${ring} ${className}`}
      aria-label={m.label}
      title={m.label}
    >
      {status === "said" ? <IconCheck className="h-3.5 w-3.5" /> : m.icon}
    </span>
  );
}

const BTN = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-[15px] font-semibold transition-colors disabled:opacity-40";
const VARIANTS = {
  primary: "bg-zinc-100 text-zinc-900 hover:bg-zinc-300",
  record: "bg-red-500 text-white hover:bg-red-600",
  secondary: "border border-zinc-700 bg-zinc-900 text-zinc-100 hover:border-zinc-500",
  ghost: "text-zinc-300 underline-offset-4 hover:underline",
  danger: "bg-red-600 text-white hover:bg-red-500",
} as const;

export function Button({
  children,
  onClick,
  variant = "primary",
  disabled,
  className = "",
  type = "button",
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: keyof typeof VARIANTS;
  disabled?: boolean;
  className?: string;
  type?: "button" | "submit";
}) {
  return (
    <button type={type} onClick={onClick} disabled={disabled} className={`${BTN} ${VARIANTS[variant]} ${className}`}>
      {children}
    </button>
  );
}

export function LinkButton({ href, children, variant = "primary", className = "" }: { href: string; children: ReactNode; variant?: keyof typeof VARIANTS; className?: string }) {
  return (
    <Link href={href} className={`${BTN} ${VARIANTS[variant]} ${className}`}>
      {children}
    </Link>
  );
}

/** A plain dark panel, hairline edge. Index cards (script segments) use .index-card instead. */
export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-zinc-800 bg-zinc-900 p-4 ${className}`}>{children}</div>;
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 text-zinc-400" role="status">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-700 border-t-red-500" />
      {label && <span>{label}</span>}
    </div>
  );
}

export function ErrorBox({ children }: { children: ReactNode }) {
  return <div className="border-l-2 border-red-500 bg-red-500/10 px-3 py-2 text-sm text-red-200">{children}</div>;
}

/** Small record icon (a tally dot), used instead of emoji. */
export function RecDot({ className = "" }: { className?: string }) {
  return <span className={`inline-block h-2.5 w-2.5 rounded-full bg-red-500 ${className}`} aria-hidden />;
}

export function MicIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  );
}

export function Disclaimer() {
  return (
    <p className="text-xs text-zinc-500">
      The compliance helpers are a guide, not legal advice. Check the latest{" "}
      <a className="underline" href="https://www.ascionline.in/the-asci-code/guidelines/" target="_blank" rel="noreferrer">
        ASCI influencer guidelines
      </a>
      .
    </p>
  );
}
