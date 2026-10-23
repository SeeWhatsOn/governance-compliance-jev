import type { EngineConfig } from "../../engine/engine-config.ts";
import type { EngineDeps } from "../../engine/engine-deps.ts";
import { worstOutcome } from "../cel/worst-outcome.ts";
import { buildEvaluationLog } from "../evidence/evaluation-log.ts";
import { loadLiveRules } from "../routing/live-rules.ts";
import {
  candidateMatches,
  routeByClef,
  routedActivity,
  routingCategories,
  routingQuestion,
} from "../routing/clef-routing.ts";
import { routeActivity } from "../routing/route-activity.ts";
import type { ActivityRequest } from "./activity-request.ts";
import { actorTypeOf } from "./actor-type.ts";
import { appliedControl } from "./applied-control.ts";
import { askClef } from "./ask-clef.ts";
import type { Decision } from "./decision.ts";
import { decisionMessage } from "./decision-message.ts";
import { evaluateMatches } from "./evaluate-matches.ts";

// Steps: live rules, actor type, route, one Clef call if a matched requirement needs it, CEL, worst outcome, log.

/** Decides on one FDC3 activity and stores the decision with its evaluation log. */
export async function decideActivity(
  activity: ActivityRequest,
  config: EngineConfig,
  deps: EngineDeps,
): Promise<Decision> {
  const decidedAt = new Date().toISOString();
  const decisionId = `dec-${Bun.randomUUIDv7()}`;
  const rules = loadLiveRules(deps.ruleStore, deps.gemaraSources);
  const actorType = actorTypeOf(activity.sourceAppId, rules);
  const lookup = routeActivity(activity, rules);

  // An unknown activity asks Clef where it belongs, in the same single call as the score questions of
  // every activity it could be routed to; only the chosen activity's scores are then used.
  const categories = lookup.known ? [] : routingCategories(rules);
  const routing = categories.length > 0 ? routingQuestion(categories) : undefined;
  const candidates = lookup.known ? lookup.matches : candidateMatches(categories);
  // At most one Clef call per decision, and none unless a matched requirement uses Clef or routing is needed.
  const clef = await askClef(candidates, activity, deps.clef, routing);
  const route =
    !lookup.known && clef?.routing ? routeByClef(lookup, categories, clef.routing) : lookup;

  const outcomes = route.known
    ? evaluateMatches(
        route.matches,
        routedActivity(activity, route),
        actorType,
        clef,
        route.routedBy,
      )
    : [];

  const results = outcomes.flatMap(({ requirements }) => requirements.map((r) => r.result));
  // Unknown activities are never approved (spec "Routing" step 6).
  const outcome = route.known ? worstOutcome(results) : "Review";

  const decision: Decision = {
    decisionId,
    engineId: config.engineId,
    outcome,
    message: decisionMessage(outcome, activity, route, outcomes),
    correlationId: activity.correlationId,
    decidedAt,
    actor: { appId: activity.sourceAppId, type: actorType },
    routedBy: route.known ? route.routedBy : null,
    applied: outcomes.map(appliedControl),
    evaluationLog: buildEvaluationLog({
      decisionId,
      decidedAt,
      engineId: config.engineId,
      engineVersion: config.version,
      activity,
      actorType,
      route,
      outcomes,
    }),
  };
  deps.decisionLog.save(decision);
  return decision;
}
