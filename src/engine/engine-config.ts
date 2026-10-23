import packageJson from "../../package.json" with { type: "json" };

/** One caller's bearer token and the email it stands for (used as approver, rejecter or retirer). */
export type ApiKey = { email: string; key: string };

/** Settings for one engine deployment. */
export type EngineConfig = {
  engineId: string;
  version: string;
  /** Pinned Clef model, reported in engine info. */
  clefModel: string;
  /** Static bearer tokens, one per caller, each tied to that caller's email. */
  apiKeys: ApiKey[];
  port: number;
};

/** Env variables the engine reads. */
export type EngineEnv = Record<string, string | undefined>;

/** Builds the engine config from env (`ENGINE_ID`, `ENGINE_API_KEYS`, `CLEF_MODEL`, `PORT`). Throws on bad values. */
export function readEngineConfig(env: EngineEnv): EngineConfig {
  const engineId = env.ENGINE_ID?.trim();
  if (!engineId) throw new Error("ENGINE_ID must be set");

  const apiKeys = readApiKeys(env.ENGINE_API_KEYS ?? "");
  if (apiKeys.length === 0)
    throw new Error("ENGINE_API_KEYS must list at least one email:key (comma separated)");

  const port = Number(env.PORT ?? "3000");
  if (!Number.isInteger(port) || port < 0)
    throw new Error(`PORT must be a whole number, got "${env.PORT}"`);

  return {
    engineId,
    version: packageJson.version,
    // Stub until the Clef adapter lands and pins its own model.
    clefModel: env.CLEF_MODEL?.trim() || "unconfigured",
    apiKeys,
    port,
  };
}

// `owner@x.com:key1,other@y.com:key2`. Split at the first colon: emails have none, keys may.
function readApiKeys(raw: string): ApiKey[] {
  const entries = raw
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");
  return entries.map((entry) => {
    const colon = entry.indexOf(":");
    const email = colon === -1 ? "" : entry.slice(0, colon).trim();
    const key = colon === -1 ? "" : entry.slice(colon + 1).trim();
    if (!email || !key)
      throw new Error("Each ENGINE_API_KEYS entry must be email:key, e.g. owner@x.com:key1");
    return { email, key };
  });
}
