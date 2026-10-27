import type { Clef } from "./clef.ts";
import { createClefClient, type ClefModel } from "./cloudflare-clef.ts";
import { unconfiguredClef } from "./unconfigured-clef.ts";

/** Env variables the Clef setup reads. */
export type ClefEnv = Record<string, string | undefined>;

const clefModels: readonly ClefModel[] = ["clef", "clef-flash"];

// clef-flash p95 is ~120 ms at the vendor and ~700 ms worst case measured over REST; 2 s leaves room
// for a slow call without holding a decision for long.
const defaultTimeoutMs = 2000;

// The Workers AI client needs `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` (model `CLEF_MODEL`, default
// `clef-flash`; timeout `CLEF_TIMEOUT_MS`), or `CLEF_URL` for a local Clef. Without any, the unconfigured Clef makes every decision Review.

/** The engine's Clef, plus a startup warning when it is unconfigured. */
export type ClefSetup = { clef: Clef; warning: string | null };

/** The engine's Clef from env, or the unconfigured Clef when no credentials are set; throws on bad values. */
export function clefFromEnv(env: ClefEnv, fetchImpl?: typeof fetch): ClefSetup {
  const accountId = env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const apiToken = env.CLOUDFLARE_API_TOKEN?.trim();
  const modelSetting = env.CLEF_MODEL?.trim();
  const localUrl = env.CLEF_URL?.trim();
  if (!localUrl && !accountId && !apiToken) {
    return {
      clef: unconfiguredClef(modelSetting || "unconfigured"),
      warning:
        "CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN are not set: every decision will be Review",
    };
  }
  if (!localUrl && !accountId)
    throw new Error("CLOUDFLARE_ACCOUNT_ID must be set when CLOUDFLARE_API_TOKEN is");
  if (!localUrl && !apiToken)
    throw new Error("CLOUDFLARE_API_TOKEN must be set when CLOUDFLARE_ACCOUNT_ID is");

  const model = modelSetting || "clef-flash";
  if (!isClefModel(model))
    throw new Error(`CLEF_MODEL must be ${clefModels.join(" or ")}, got "${model}"`);

  const timeoutMs = Number(env.CLEF_TIMEOUT_MS?.trim() || defaultTimeoutMs);
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
    throw new Error(
      `CLEF_TIMEOUT_MS must be a whole number of milliseconds above 0, got "${env.CLEF_TIMEOUT_MS}"`,
    );
  }

  // CLEF_URL wins: the same model served locally (e.g. Ollama), so no Cloudflare credentials are needed.
  const clef = createClefClient({
    endpoint: localUrl
      ? { url: localUrl }
      : { accountId: accountId ?? "", apiToken: apiToken ?? "" },
    model,
    timeoutMs,
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
  });
  return { clef, warning: null };
}

function isClefModel(model: string): model is ClefModel {
  return (clefModels as readonly string[]).includes(model);
}
