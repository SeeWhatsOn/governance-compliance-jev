import { rulesFileSchema, type RulesFile } from "../../rule-sets/rules-file.ts";
import { rulesHash } from "../../rule-sets/rules-hash.ts";
import type { SailExtensionStorage } from "../sail-contract.ts";
import { readRuleSets, writeRuleSets } from "../stored-settings.ts";

// What the settings screen does to the stored rule sets. Each change reads storage fresh and
// writes it straight back, so nothing lives in the screen and a remount shows the same sets.

/** Outcome of a change: done, or the reasons it was refused, written for the user. */
export type ChangeResult = { ok: true; id: string } | { ok: false; errors: string[] };

/** Checks pasted text against the rules file schema and stores it as a new, switched-on rule set. */
export async function addRuleSet(
  storage: SailExtensionStorage,
  text: string,
): Promise<ChangeResult> {
  const parsed = parseRulesFile(text);
  if (!parsed.ok) return parsed;
  const id = ruleSetId(parsed.file);
  const sets = await readRuleSets(storage);
  if (sets[id] !== undefined) {
    return {
      ok: false,
      errors: [`"${parsed.file.name}" is already added, with these same rules.`],
    };
  }
  await writeRuleSets(storage, { ...sets, [id]: { id, enabled: true, file: parsed.file } });
  return { ok: true, id };
}

/** Switches a rule set on or off for the check. */
export async function setRuleSetEnabled(
  storage: SailExtensionStorage,
  id: string,
  enabled: boolean,
): Promise<ChangeResult> {
  const sets = await readRuleSets(storage);
  const set = sets[id];
  if (set === undefined) return missing;
  await writeRuleSets(storage, { ...sets, [id]: { ...set, enabled } });
  return { ok: true, id };
}

/**
 * Checks edited text again and saves it over the rule set, keeping its id and on/off state. The
 * hash is recomputed from the edited rules, so decisions name the rules that actually ran.
 */
export async function editRuleSet(
  storage: SailExtensionStorage,
  id: string,
  text: string,
): Promise<ChangeResult> {
  const parsed = parseRulesFile(text);
  if (!parsed.ok) return parsed;
  const sets = await readRuleSets(storage);
  const set = sets[id];
  if (set === undefined) return missing;
  const file = { ...parsed.file, rulesHash: await rulesHash(parsed.file.rules) };
  await writeRuleSets(storage, { ...sets, [id]: { ...set, file } });
  return { ok: true, id };
}

/** Removes a rule set. */
export async function deleteRuleSet(
  storage: SailExtensionStorage,
  id: string,
): Promise<ChangeResult> {
  const sets = await readRuleSets(storage);
  if (sets[id] === undefined) return missing;
  const { [id]: _deleted, ...rest } = sets;
  await writeRuleSets(storage, rest);
  return { ok: true, id };
}

// Another Sail window may have deleted it since this screen last read storage.
const missing: ChangeResult = { ok: false, errors: ["That rule set has already been deleted."] };

function parseRulesFile(
  text: string,
): { ok: true; file: RulesFile } | { ok: false; errors: string[] } {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { ok: false, errors: [`This isn't valid JSON: ${reason}`] };
  }
  const result = rulesFileSchema.safeParse(json);
  if (!result.success) {
    return { ok: false, errors: result.error.issues.map((i) => `${where(i.path)}: ${i.message}`) };
  }
  return { ok: true, file: result.data };
}

// `rules[0].thresholds.block`, the way the user would find it in the file.
function where(path: readonly PropertyKey[]): string {
  if (path.length === 0) return "file";
  return path
    .map((key, index) => {
      if (typeof key === "number") return `[${key}]`;
      return index === 0 ? String(key) : `.${String(key)}`;
    })
    .join("");
}

// Readable and stable: the same file always gets the same id, so a second paste is caught.
function ruleSetId(file: RulesFile): string {
  const slug = file.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const shortHash = file.rulesHash.slice("sha256:".length, "sha256:".length + 8);
  return slug === "" ? shortHash : `${slug}-${shortHash}`;
}
