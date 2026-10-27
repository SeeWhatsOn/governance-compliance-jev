/**
 * `sha256:<hex>` of the rules as JSON, so a logged decision shows exactly which rules ran.
 * Hashes the value as parsed, keys in the order sent, so the same rules always give the same hash.
 */
export function rulesHash(rules: unknown): string {
  return `sha256:${new Bun.CryptoHasher("sha256").update(JSON.stringify(rules)).digest("hex")}`;
}
