import { timingSafeEqual } from "node:crypto";

// Hashing first gives equal-length buffers, so the compare time doesn't leak key length.
function sameKey(a: string, b: string): boolean {
  const hash = (s: string) => new Bun.CryptoHasher("sha256").update(s).digest();
  return timingSafeEqual(hash(a), hash(b));
}

/** True when the request may pass: no key is set, or `Authorization: Bearer <key>` carries it. */
export function hasApiKey(req: Request, apiKey: string | null): boolean {
  if (apiKey === null) return true;
  const token = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  return token !== undefined && sameKey(token, apiKey);
}
