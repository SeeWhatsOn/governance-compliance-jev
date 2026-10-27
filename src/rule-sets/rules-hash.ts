const prefix = "sha256:";

/**
 * `sha256:<hex>` of the rules as JSON, so a logged decision shows exactly which rules ran.
 * Hashes the value as parsed, keys in the order sent, so the same rules always give the same hash.
 */
export async function rulesHash(rules: unknown): Promise<string> {
  // Web Crypto, not Bun's hasher: the settings screen hashes edited rules in the browser.
  const bytes = new TextEncoder().encode(JSON.stringify(rules));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return `${prefix}${Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

/** The first `length` hex digits of a `sha256:<hex>` rules hash, for short readable ids. */
export function shortRulesHash(hash: string, length: number): string {
  return hash.slice(prefix.length, prefix.length + length);
}
