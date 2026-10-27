import type { StoredRuleSets } from "../stored-settings.ts";

// A decision names the rule that fired by its id, so two switched-on sets using the same id
// would make a Block or Review reason ambiguous. The screen warns; it doesn't refuse.

/** One warning per rule id that more than one switched-on rule set uses. */
export function ruleIdClashes(sets: StoredRuleSets): string[] {
  const setNamesByRuleId = new Map<string, string[]>();
  for (const set of Object.values(sets)) {
    if (!set.enabled) continue;
    for (const ruleId of new Set(set.file.rules.map((rule) => rule.id))) {
      setNamesByRuleId.set(ruleId, [...(setNamesByRuleId.get(ruleId) ?? []), set.file.name]);
    }
  }
  const warnings: string[] = [];
  for (const [ruleId, names] of setNamesByRuleId) {
    if (names.length < 2) continue;
    const quoted = names.map((name) => `"${name}"`);
    warnings.push(
      names.length === 2
        ? `Rule "${ruleId}" is in both ${quoted[0]} and ${quoted[1]}.`
        : `Rule "${ruleId}" is in ${quoted.slice(0, -1).join(", ")} and ${quoted.at(-1)}.`,
    );
  }
  return warnings;
}
