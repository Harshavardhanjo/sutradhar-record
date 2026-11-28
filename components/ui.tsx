"use client";
import type { ItemStatus, MustSayItem } from "@/lib/types";
import Link from "next/link";
import type { ReactNode } from "react";

export const STATUS_META: Record<ItemStatus, { icon: string; label: string; cls: string; chip: string }> = {
  said: { icon: "✓", label: "said", cls: "text-emerald-400", chip: "bg-emerald-500/15 border-emerald-500/50 text-emerald-200" },
  maybe: { icon: "?", label: "maybe", cls: "text-amber-300", chip: "bg-amber-500/15 border-amber-400/60 text-amber-100" },
  missing: { icon: "✗", label: "not said", cls: "text-zinc-400", chip: "bg-zinc-800/80 border-zinc-700 text-zinc-300" },
  forbidden: { icon: "⚠", label: "forbidden said", cls: "text-red-400", chip: "bg-red-500/20 border-red-500/70 text-red-100" },
};

export const KIND_LABEL: Record<string, string> = {
  promo_code: "Promo code",
  url: "URL",
  brand_name: "Brand name",
  product_name: "Product",
  price_offer: "Price / offer",
  talking_point: "Talking point",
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

export function StatusIcon({ status, className = "" }: { status: ItemStatus; className?: string }) {
  const m = STATUS_META[status];
  return (
    <span className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-sm font-bold ${m.chip} ${className}`} aria-label={m.label}>
      {m.icon}
    </span>
  );
}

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
  variant?: "primary" | "secondary" | "ghost" | "danger";
  disabled?: boolean;
  className?: string;
  type?: "button" | "submit";
}) {
  const v = {
    primary: "bg-amber-400 text-zinc-950 hover:bg-amber-300 font-semibold",
    secondary: "bg-zinc-800 text-zinc-100 hover:bg-zinc-700 border border-zinc-700",
    ghost: "text-zinc-300 hover:bg-zinc-800",
    danger: "bg-red-600 text-white hover:bg-red-500 font-semibold",
  }[variant];
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-[15px] transition active:scale-[0.98] disabled:opacity-50 ${v} ${className}`}
    >
      {children}
    </button>
  );
}

export function LinkButton({ href, children, variant = "primary", className = "" }: { href: string; children: ReactNode; variant?: "primary" | "secondary"; className?: string }) {
  const v = variant === "primary" ? "bg-amber-400 text-zinc-950 hover:bg-amber-300 font-semibold" : "bg-zinc-800 text-zinc-100 hover:bg-zinc-700 border border-zinc-700";
  return (
    <Link href={href} className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-[15px] transition active:scale-[0.98] ${v} ${className}`}>
      {children}
    </Link>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 ${className}`}>{children}</div>;
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 text-zinc-300">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-zinc-600 border-t-amber-400" />
      {label && <span>{label}</span>}
    </div>
  );
}

export function ErrorBox({ children }: { children: ReactNode }) {
  return <div className="rounded-xl border border-red-500/50 bg-red-500/10 p-3 text-sm text-red-200">{children}</div>;
}

export function Disclaimer() {
  return (
    <p className="text-xs text-zinc-500">
      Compliance helpers are a helper, not legal advice.{" "}
      <a className="underline" href="https://www.ascionline.in/the-asci-code/guidelines/" target="_blank" rel="noreferrer">
        ASCI influencer guidelines
      </a>{" "}
      — check the latest rules.
    </p>
  );
}
