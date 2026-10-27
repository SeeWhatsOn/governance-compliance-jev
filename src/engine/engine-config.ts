import packageJson from "../../package.json" with { type: "json" };

/** Settings for one engine deployment. */
export type EngineConfig = {
  version: string;
  /** The one bearer key `/decide` needs, or null when `/decide` is open to anyone. */
  apiKey: string | null;
  port: number;
};

/** Env variables the engine reads. */
export type EngineEnv = Record<string, string | undefined>;

/** Builds the engine config from env (`ENGINE_API_KEY`, `PORT`). Throws on bad values. Clef's env is read by `clefFromEnv`. */
export function readEngineConfig(env: EngineEnv): EngineConfig {
  const port = Number(env.PORT ?? "3000");
  if (!Number.isInteger(port) || port < 0)
    throw new Error(`PORT must be a whole number, got "${env.PORT}"`);

  return {
    version: packageJson.version,
    apiKey: env.ENGINE_API_KEY?.trim() || null,
    port,
  };
}

/** The start-up warning for an engine with no API key, or null when it has one. */
export function openAccessWarning(config: EngineConfig): string | null {
  return config.apiKey === null
    ? "Warning: ENGINE_API_KEY is not set, so POST /decide is open to anyone who can reach this engine."
    : null;
}
