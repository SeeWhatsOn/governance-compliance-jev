import type { JevRule } from "../../rule-sets/rule-set.ts";
import type { RulesFile } from "../../rule-sets/rules-file.ts";
import type { StoredRuleSets } from "../stored-settings.ts";
import type { WatchedActivity } from "./watched-activity.ts";

/** Which rules apply to a message: none, all rules of the matching sets, or a clash of rule ids. */
export type ActiveRules =
  | { kind: "none" }
  | { kind: "rules"; rules: JevRule[] }
  | { kind: "duplicateIds"; ruleIds: string[] };

// Watch matching, per rule set: every non-empty list must contain the message's value, and an
// empty list means "any" for its field. So a set whose three lists are all empty matches every
// watched message. A broadcast has no intent, so a set that lists intents never matches one.
function watchMatches(watch: RulesFile["watch"], { activity, contextType }: WatchedActivity) {
  const intent = activity.kind === "raiseIntent" ? activity.intent : null;
  const allows = (list: string[], value: string | null) =>
    list.length === 0 || (value !== null && list.includes(value));
  return (
    allows(watch.sourceAppIds, activity.sourceAppId) &&
    allows(watch.intents, intent) &&
    allows(watch.contextTypes, contextType)
  );
}

/** Joins the rules of every enabled set whose watch matches the message. */
export function activeRules(sets: StoredRuleSets, watched: WatchedActivity): ActiveRules {
  const rules = Object.values(sets)
    .filter((set) => set.enabled && watchMatches(set.file.watch, watched))
    .flatMap((set) => set.file.rules);
  if (rules.length === 0) return { kind: "none" };
  // Rule ids are the engine's question ids, so it refuses a repeat; say which ones clash instead.
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const rule of rules) (seen.has(rule.id) ? repeated : seen).add(rule.id);
  if (repeated.size > 0) return { kind: "duplicateIds", ruleIds: [...repeated] };
  return { kind: "rules", rules };
}
