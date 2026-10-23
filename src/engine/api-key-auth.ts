import { timingSafeEqual } from "node:crypto";
import type { ApiKey } from "./engine-config.ts";

// Hashing first gives equal-length buffers, so the compare time doesn't leak key length.
function sameKey(a: string, b: string): boolean {
  const hash = (s: string) => new Bun.CryptoHasher("sha256").update(s).digest();
  return timingSafeEqual(hash(a), hash(b));
}

/** The email of the caller whose key is in `Authorization: Bearer <key>`, or null when no key matches. */
export function callerFor(req: Request, apiKeys: ApiKey[]): string | null {
  const match = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "");
  const token = match?.[1];
  if (!token) return null;
  return apiKeys.find((apiKey) => sameKey(token, apiKey.key))?.email ?? null;
}
