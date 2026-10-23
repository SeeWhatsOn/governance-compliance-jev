import { clefFailureText, type ClefCall, type ClefRoutingQuestion } from "../clef/clef.ts";
import type { ActivityRequest } from "../decide/activity-request.ts";
import { fdc3ContextTypeOf } from "./check-fdc3-context.ts";
import { fdc3StandardContextTypes } from "./fdc3-standard-activities.ts";
import type { LiveRule } from "./live-rules.ts";
import { matchesFor, type Route, type RouteMatch } from "./route-activity.ts";

// Clef routing for unknown or invalid activities (spec "Routing" steps 4 to 6). Clef only picks which
// activity's rules run; CEL still decides. The confidence Clef needs comes from policy, never from code.

/** The option Clef picks when the activity is none of the offered ones. */
export const noneOption = "none";

/** An activity Clef may route an unknown activity to: its rules and the policy's routing threshold. */
export type RoutingCategory = {
  activityId: string;
  description: string;
  threshold: number;
  matches: RouteMatch[];
};

/** What Clef answered to the routing question, before it is held against the policy threshold. */
export type ClefRoutingAnswer = ClefCall & {
  question: ClefRoutingQuestion;
  choice?: string;
  confidence?: number;
};

/** The routing answer as logged, plus the policy threshold of the activity Clef chose, if it chose one. */
export type ClefRoutingEvidence = ClefRoutingAnswer & { threshold?: number };

// When several requirements set a threshold for the same activity, the strictest (highest) wins.

/** Every activity a live requirement applies to whose policy sets a routing threshold. */
export function routingCategories(rules: readonly LiveRule[]): RoutingCategory[] {
  const thresholds = new Map<string, number>();
  const descriptions = new Map<string, string>();
  for (const rule of rules) {
    for (const req of Object.values(rule.requirements)) {
      if (req.routingThreshold === undefined) continue;
      for (const activityId of req.applicability) {
        if (activityId === noneOption) continue;
        thresholds.set(activityId, Math.max(thresholds.get(activityId) ?? 0, req.routingThreshold));
        if (!descriptions.has(activityId))
          descriptions.set(activityId, rule.activities[activityId] ?? activityId);
      }
    }
  }
  return [...thresholds].map(([activityId, threshold]) => ({
    activityId,
    description: descriptions.get(activityId) ?? activityId,
    threshold,
    matches: matchesFor(rules, [activityId]),
  }));
}

/** The choice question that asks Clef which activity an unknown one is, with a `none` option. */
export function routingQuestion(categories: readonly RoutingCategory[]): ClefRoutingQuestion {
  const options: Record<string, string> = {};
  for (const { activityId, description } of categories) options[activityId] = description;
  options[noneOption] = "None of these activities.";
  return { id: "route", text: "Which of these activities is this FDC3 activity?", options };
}

/** Every category's rules in one list, each bundle once, for the single Clef call that also routes. */
export function candidateMatches(categories: readonly RoutingCategory[]): RouteMatch[] {
  const byBundle = new Map<string, RouteMatch>();
  for (const { matches } of categories) {
    for (const { rule, requirementIds } of matches) {
      const seen = byBundle.get(rule.stored.bundleId);
      const ids = new Set([...(seen?.requirementIds ?? []), ...requirementIds]);
      byBundle.set(rule.stored.bundleId, { rule, requirementIds: [...ids] });
    }
  }
  return [...byBundle.values()];
}

// Below the threshold, or with no usable answer, the activity stays unknown (Review) with the reason why.

/** Routes an unknown activity to the rules of the activity Clef chose, if Clef beats that policy threshold. */
export function routeByClef(
  unknown: Extract<Route, { known: false }>,
  categories: readonly RoutingCategory[],
  answer: ClefRoutingAnswer,
): Route {
  const stay = (why: string, clef: ClefRoutingEvidence): Route => ({
    ...unknown,
    reason: `${unknown.reason} ${why}`,
    clef,
  });
  if (
    answer.status !== "answered" ||
    answer.choice === undefined ||
    answer.confidence === undefined
  ) {
    const failure = answer.status === "answered" ? "unavailable" : answer.status;
    return stay(`It could not be routed: ${clefFailureText(failure)}.`, answer);
  }
  if (answer.choice === noneOption) return stay("Clef matched it to no governed activity.", answer);
  const category = categories.find((c) => c.activityId === answer.choice);
  if (!category) return stay(`Clef chose ${answer.choice}, which was not offered.`, answer);

  const clef = { ...answer, threshold: category.threshold };
  if (answer.confidence > category.threshold) {
    return { known: true, routedBy: "clef", keys: unknown.keys, matches: category.matches, clef };
  }
  return stay(
    `Clef was not confident enough to route it to ${category.activityId} (${answer.confidence}; policy needs above ${category.threshold}).`,
    clef,
  );
}

// Raised as the intent Clef chose, a renamed order is judged as an order. A context-type choice leaves the
// activity as it is. The log keeps the original.

/** The activity as CEL sees it once Clef has routed it. */
export function routedActivity(activity: ActivityRequest, route: Route): ActivityRequest {
  if (!route.known || route.routedBy !== "clef") return activity;
  const chosen = route.clef?.choice;
  if (chosen === undefined || isContextType(chosen, activity, route.matches)) return activity;
  if (activity.kind === "raiseIntent") return { ...activity, intent: chosen };
  const { sourceAppId, context, correlationId } = activity;
  return { kind: "raiseIntent", sourceAppId, intent: chosen, context, correlationId };
}

// Applicability ids are intent names or context types. Scaffolded Gemara records which; for Gemara that
// doesn't, a choice is taken as a context type when FDC3 defines it as one or it is the activity's own.
function isContextType(
  activityId: string,
  activity: ActivityRequest,
  matches: readonly RouteMatch[],
): boolean {
  const recorded = matches.map(({ rule }) => rule.activityKinds[activityId]).find(Boolean);
  if (recorded) return recorded === "contextType";
  return (
    fdc3StandardContextTypes.has(activityId) ||
    fdc3ContextTypeOf(activity.context).type === activityId
  );
}
