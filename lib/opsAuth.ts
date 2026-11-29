// /ops access check (N6), server-side only. No OPS_SECRET, a short one, or a wrong key → the page 404s,
// so the route looks like it doesn't exist.
import { createHash, timingSafeEqual } from "node:crypto";

/** Shorter secrets are treated as unset: a guessable key would expose the page. */
export const OPS_SECRET_MIN = 16;

export function opsKeyOk(given: unknown, secret = process.env.OPS_SECRET): boolean {
  if (!secret || secret.length < OPS_SECRET_MIN || typeof given !== "string" || !given) return false;
  // Hash both sides so the comparison is constant-time whatever the lengths.
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b);
}
