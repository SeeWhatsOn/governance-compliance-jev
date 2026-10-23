import { shortRequirementId, type RequirementResult } from "../../rule-bundles/rule-bundle.ts";
import { GEMARA_VERSION } from "../../write-rules/check-gemara/check-gemara.ts";
import { worstResult } from "../cel/worst-outcome.ts";
import { describeActivity, type ActivityRequest } from "../decide/activity-request.ts";
import type { ClefEvidence } from "../decide/ask-clef.ts";
import type { ActorType } from "../decide/actor-type.ts";
import type { RequirementOutcome, RuleOutcome } from "../decide/evaluate-matches.ts";
import type { ClefRoutingEvidence } from "../routing/clef-routing.ts";
import type { Route } from "../routing/route-activity.ts";
import type {
  AssessmentLog,
  ControlEvaluation,
  EvaluationLog,
  Evidence,
} from "./gemara-evaluation-log.ts";

// Builds one Gemara v1.6.0 EvaluationLog per decision. Shape recorded in docs/adr/0004-evaluation-log-shape.md.

/** Everything one decision's log is built from. */
export type DecisionEvidence = {
  decisionId: string;
  decidedAt: string;
  engineId: string;
  engineVersion: string;
  activity: ActivityRequest;
  actorType: ActorType;
  route: Route;
  outcomes: RuleOutcome[];
};

/** The engine's own control for activities no live control covers; Review for unknowns lands here. */
export const routingControl = {
  referenceId: "compliance-engine-routing",
  entryId: "engine-activity-routing",
};
const ruleBundlesRef = "rule-bundles";

/** Builds the Gemara evaluation log for one decision. */
export function buildEvaluationLog(evidence: DecisionEvidence): EvaluationLog {
  const evaluations =
    evidence.outcomes.length > 0
      ? evidence.outcomes.map((o) => controlEvaluation(o, evidence))
      : [routingEvaluation(evidence)];
  return {
    metadata: {
      id: evidence.decisionId,
      type: "EvaluationLog",
      "gemara-version": GEMARA_VERSION,
      date: evidence.decidedAt,
      description: `Engine ${evidence.engineId} decision on ${describeActivity(evidence.activity)} from ${evidence.activity.sourceAppId} (correlation ${evidence.activity.correlationId}).`,
      author: {
        id: `compliance-engine-${evidence.engineId}`,
        name: `Compliance Engine ${evidence.engineId}`,
        type: "Software",
        version: evidence.engineVersion,
      },
      "mapping-references": mappingReferences(evidence),
    },
    target: {
      id: evidence.activity.sourceAppId,
      name: evidence.activity.sourceAppId,
      type: "Software",
      environment: evidence.engineId,
    },
    result: worstResult(evaluations.map((e) => e.result)),
    evaluations,
  };
}

function mappingReferences(
  evidence: DecisionEvidence,
): EvaluationLog["metadata"]["mapping-references"] {
  const refs = new Map<string, { id: string; title: string; version: string }>();
  for (const { rule } of evidence.outcomes) {
    refs.set(rule.catalog.id, rule.catalog);
    refs.set(rule.policy.id, rule.policy);
  }
  if (evidence.outcomes.length > 0) {
    refs.set(ruleBundlesRef, {
      id: ruleBundlesRef,
      title: `Rule bundles on engine ${evidence.engineId}`,
      version: evidence.engineVersion,
    });
  } else {
    refs.set(routingControl.referenceId, {
      id: routingControl.referenceId,
      title: "Compliance engine activity routing",
      version: evidence.engineVersion,
    });
  }
  return [...refs.values()];
}

function controlEvaluation(
  { rule, requirements }: RuleOutcome,
  evidence: DecisionEvidence,
): ControlEvaluation {
  const { controlId } = rule;
  const result = worstResult(requirements.map((r) => r.result));
  return {
    name: controlId,
    result,
    message: `${controlId} ${result} for ${describeActivity(evidence.activity)} by ${evidence.actorType} ${evidence.activity.sourceAppId}.`,
    control: { "reference-id": rule.catalog.id, "entry-id": controlId },
    "assessment-logs": requirements.map((outcome) => assessmentLog(rule, outcome, evidence)),
  };
}

function assessmentLog(
  rule: RuleOutcome["rule"],
  outcome: RequirementOutcome,
  evidence: DecisionEvidence,
): AssessmentLog {
  const { bundleId, version, bundle, controlOwner } = rule.stored;
  const requirement = rule.requirements[outcome.requirementId];
  const routedBy = evidence.route.known ? evidence.route.routedBy : null;
  const steps = [
    `route:${routedBy ?? "lookup"}`,
    ...(outcome.clef ? [`clef:${outcome.clef.questionSet}`] : []),
    `cel:${outcome.requirementId}`,
  ];
  return {
    requirement: { "reference-id": rule.catalog.id, "entry-id": outcome.requirementId },
    ...(requirement?.planId
      ? { plan: { "reference-id": rule.policy.id, "entry-id": requirement.planId } }
      : {}),
    description: `CEL ${bundleId} v${version} requirement ${shortRequirementId(outcome.requirementId)}`,
    result: outcome.result,
    message: assessmentMessage(outcome),
    applicability: requirement?.applicability.length
      ? requirement.applicability
      : evidence.route.keys,
    steps,
    "steps-executed": steps.length,
    start: outcome.start,
    end: outcome.end,
    "confidence-level": outcome.review ? "Undetermined" : "High",
    evidence: [
      {
        id: "bundle",
        type: "RuleBundle",
        "collected-at": outcome.end,
        payload: {
          bundleId,
          version,
          ...rule.approval,
          controlOwner,
          policy: bundle.policy,
          routedBy,
          actor: { appId: evidence.activity.sourceAppId, type: evidence.actorType },
        },
        source: {
          "reference-id": ruleBundlesRef,
          "entry-id": bundleId,
          coordinate: `versions/${version}`,
        },
      },
      ...(evidence.route.clef ? [clefRoutingEvidence(evidence.route.clef)] : []),
      ...(outcome.clef ? [clefEvidence(outcome.clef)] : []),
    ],
  };
}

function assessmentMessage({ review, result }: RequirementOutcome): string {
  if (!review) return result;
  if (review.cause === "routed-only")
    return `Needs Review: ${review.detail}, and a routing guess alone cannot approve`;
  return `Could not evaluate, so Needs Review: ${review.detail}`;
}

// What Clef was asked and answered for this requirement; the bundle version is the question set's version.
function clefEvidence(clef: ClefEvidence): Evidence {
  const { answeredAt, ...payload } = clef;
  return { id: "clef", type: "ClefScores", "collected-at": answeredAt, payload };
}

// Where Clef routed an unknown activity, how sure it was and the policy threshold it had to beat.
function clefRoutingEvidence(clef: ClefRoutingEvidence): Evidence {
  const { answeredAt, ...payload } = clef;
  return { id: "clef-routing", type: "ClefRouting", "collected-at": answeredAt, payload };
}

// No live control applied: either a known activity nothing governs (Not Applicable) or an unknown one (Review).
function routingEvaluation(evidence: DecisionEvidence): ControlEvaluation {
  const { route } = evidence;
  const result: RequirementResult = route.known ? "Not Applicable" : "Needs Review";
  const message = route.known
    ? `No live control governs ${describeActivity(evidence.activity)}.`
    : `Unknown activity: ${route.reason}`;
  const control = {
    "reference-id": routingControl.referenceId,
    "entry-id": routingControl.entryId,
  };
  return {
    name: routingControl.entryId,
    result,
    message,
    control,
    "assessment-logs": [
      {
        requirement: { ...control, "entry-id": `${routingControl.entryId}.ar01` },
        description: "Route the activity by lookup on known intents and context types",
        result,
        message,
        applicability: route.keys.length > 0 ? route.keys : ["unknown"],
        steps: route.clef ? ["route:lookup", "route:clef"] : ["route:lookup"],
        "steps-executed": route.clef ? 2 : 1,
        start: evidence.decidedAt,
        end: evidence.decidedAt,
        "confidence-level": "High",
        evidence: [
          {
            id: "activity",
            type: "FDC3Activity",
            "collected-at": evidence.decidedAt,
            payload: {
              activity: evidence.activity,
              actor: { appId: evidence.activity.sourceAppId, type: evidence.actorType },
            },
          },
          ...(route.clef ? [clefRoutingEvidence(route.clef)] : []),
        ],
      },
    ],
  };
}
