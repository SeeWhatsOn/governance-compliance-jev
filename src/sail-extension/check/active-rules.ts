import type { JevRule } from "../../rule-sets/rule-set.ts";
import type { RulesFile } from "../../rule-sets/rules-file.ts";
import type { StoredRuleSets } from "../stored-settings.ts";
import type { WatchedActivity } from "./watched-activity.ts";

/** Which rules apply to a message: none, or all rules of the matching sets. */
export type ActiveRules = { kind: "none" } | { kind: "rules"; rules: JevRule[] };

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

/**
 * Joins the rules of every enabled set whose watch matches the message. Each rule's id becomes
 * `<set id>/<rule id>`: rule ids are the engine's question ids and must not repeat, and set ids
 * are unique, so two sets can share a rule id and every decision still names the set.
 */
export function activeRules(sets: StoredRuleSets, watched: WatchedActivity): ActiveRules {
  const rules = Object.values(sets)
    .filter((set) => set.enabled && watchMatches(set.file.watch, watched))
    .flatMap((set) => set.file.rules.map((rule) => ({ ...rule, id: `${set.id}/${rule.id}` })));
  return rules.length === 0 ? { kind: "none" } : { kind: "rules", rules };
}
