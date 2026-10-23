import { intentOf, type ActivityRequest } from "../decide/activity-request.ts";
import type { ClefRoutingEvidence } from "./clef-routing.ts";
import { fdc3ContextTypeOf } from "./check-fdc3-context.ts";
import { fdc3StandardContextTypes, fdc3StandardIntents } from "./fdc3-standard-activities.ts";
import type { LiveRule } from "./live-rules.ts";

/** How the rules for an activity were chosen: exact lookup, or Clef's routing guess for an unknown one. */
export type RoutedBy = "lookup" | "clef";

/** One live bundle that applies, and which of its requirements apply. */
export type RouteMatch = { rule: LiveRule; requirementIds: string[] };

// `clef` is what Clef said when it was asked to route an unknown activity.

/** Where an activity was routed: to matching rules (possibly none), or nowhere because it is unknown. */
export type Route =
  | {
      known: true;
      routedBy: RoutedBy;
      keys: string[];
      matches: RouteMatch[];
      clef?: ClefRoutingEvidence;
    }
  | { known: false; keys: string[]; reason: string; clef?: ClefRoutingEvidence };

// Spec "Routing" steps 1 to 3. The activity's keys are its intent name and context type (a broadcast has only
// the context type). Known means FDC3 defines it or a live control's Gemara names it, and the context is a
// valid FDC3 context. A requirement applies when its Gemara applicability lists a key.

/** Lookup routing: the live rules whose applicability lists the activity's keys, or unknown. */
export function routeActivity(activity: ActivityRequest, rules: readonly LiveRule[]): Route {
  const intent = intentOf(activity);
  const intentKeys = intent === null ? [] : [intent];
  const context = fdc3ContextTypeOf(activity.context);
  if (!context.valid) {
    const keys = context.type === null ? intentKeys : [...intentKeys, context.type];
    return { known: false, keys, reason: context.problem };
  }
  const contextType = context.type;
  const keys = [...intentKeys, contextType];

  const named = new Set(
    rules.flatMap((rule) => Object.values(rule.requirements).flatMap((req) => req.applicability)),
  );
  const unknownIntent = intentKeys.find((key) => !fdc3StandardIntents.has(key) && !named.has(key));
  if (unknownIntent !== undefined)
    return { known: false, keys, reason: `${unknownIntent} is not a known intent.` };
  if (!fdc3StandardContextTypes.has(contextType) && !named.has(contextType)) {
    return { known: false, keys, reason: `${contextType} is not a known context type.` };
  }
  return { known: true, routedBy: "lookup", keys, matches: matchesFor(rules, keys) };
}

/** Every live bundle with a requirement whose applicability lists one of `keys`, and those requirements. */
export function matchesFor(rules: readonly LiveRule[], keys: readonly string[]): RouteMatch[] {
  const matches: RouteMatch[] = [];
  for (const rule of rules) {
    const requirementIds = Object.entries(rule.requirements)
      .filter(([, req]) => req.applicability.some((activityId) => keys.includes(activityId)))
      .map(([id]) => id);
    if (requirementIds.length > 0) matches.push({ rule, requirementIds });
  }
  return matches;
}
