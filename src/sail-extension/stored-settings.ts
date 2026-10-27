import { z } from "zod";
import { rulesFileSchema } from "../rule-sets/rules-file.ts";
import type { SailExtensionStorage } from "./sail-contract.ts";

// What the settings screen writes to Sail host storage and the check reads back on every call.
// Rule sets are an object keyed by id, not an array: sail-v2-web merges stored values, and a
// shorter array saved over a longer one keeps the old items, so deleted rule sets would return.

/** The result of checking or saving user input: done (with `T`'s fields), or why not, for the user. */
export type SettingsResult<T extends object = object> =
  | ({ ok: true } & T)
  | { ok: false; errors: string[] };

/** Storage key for the rule sets. */
export const RULE_SETS_KEY = "ruleSets";

/** Storage key for the engine settings. */
export const ENGINE_SETTINGS_KEY = "engine";

const storedRuleSetSchema = z
  .object({
    id: z.string().min(1),
    enabled: z.boolean(),
    file: rulesFileSchema,
  })
  .strict();

/** One pasted rules file plus whether the check uses it. */
export type StoredRuleSet = z.infer<typeof storedRuleSetSchema>;

/** All rule sets, keyed by their `id`. */
export type StoredRuleSets = Record<string, StoredRuleSet>;

const engineSettingsSchema = z.object({ engineId: z.string().min(1), apiKey: z.string().min(1) });

/** The engine ID and API key the check sends with each `/decide` call. */
export type EngineSettings = z.infer<typeof engineSettingsSchema>;

/** Reads the rule sets, dropping any entry that no longer matches the shape. */
export async function readRuleSets(storage: SailExtensionStorage): Promise<StoredRuleSets> {
  const raw = await storage.get<unknown>(RULE_SETS_KEY);
  if (raw === null || typeof raw !== "object") return {};
  const sets: StoredRuleSets = {};
  for (const [id, value] of Object.entries(raw)) {
    const parsed = storedRuleSetSchema.safeParse(value);
    if (parsed.success && parsed.data.id === id) sets[id] = parsed.data;
  }
  return sets;
}

/** Reads the engine settings, or `null` when they are missing or incomplete. */
export async function readEngineSettings(
  storage: SailExtensionStorage,
): Promise<EngineSettings | null> {
  const parsed = engineSettingsSchema.safeParse(await storage.get<unknown>(ENGINE_SETTINGS_KEY));
  return parsed.success ? parsed.data : null;
}

/** Trims and saves the engine settings, or names each field left blank. */
export async function saveEngineSettings(
  storage: SailExtensionStorage,
  input: EngineSettings,
): Promise<SettingsResult> {
  const settings = { engineId: input.engineId.trim(), apiKey: input.apiKey.trim() };
  const errors = [
    ...(settings.engineId === "" ? ["Engine ID is required."] : []),
    ...(settings.apiKey === "" ? ["API key is required."] : []),
  ];
  if (errors.length > 0) return { ok: false, errors };
  await storage.set(ENGINE_SETTINGS_KEY, settings);
  return { ok: true };
}

/** Saves all rule sets at once, replacing what was stored. */
export async function writeRuleSets(
  storage: SailExtensionStorage,
  sets: StoredRuleSets,
): Promise<void> {
  await storage.set(RULE_SETS_KEY, sets);
}
