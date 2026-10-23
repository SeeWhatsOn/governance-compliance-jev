import type { ClefQuestion } from "../../rule-bundles/rule-bundle.ts";
import {
  clefFailureText,
  type Clef,
  type ClefAnswer,
  type ClefCall,
  type ClefRoutingQuestion,
  type ClefScoreQuestion,
} from "../clef/clef.ts";
import type { ClefRoutingAnswer } from "../routing/clef-routing.ts";
import type { RouteMatch } from "../routing/route-activity.ts";
import { intentOf, type ActivityRequest } from "./activity-request.ts";
import type { Facts } from "./cel-input.ts";

/** What Clef said about one requirement's question set, logged as `ClefScores` evidence. */
export type ClefEvidence = ClefCall & {
  questionSet: string;
  /** Question sets live on the bundle, so the bundle version is the question set's version. */
  bundleId: string;
  bundleVersion: number;
  questions: ClefQuestion[];
  /** Scores by question id; only the ones Clef answered. */
  scores: Record<string, number>;
};

/** The facts and evidence for one Clef-backed requirement; `problem` says why some or all scores are missing. */
export type ClefReading = { facts: Facts; evidence: ClefEvidence; problem?: string };

/** Clef's readings per bundle and requirement, plus its routing answer when it was asked to route. */
export type ClefReadings = {
  readingFor: (bundleId: string, requirementId: string) => ClefReading | undefined;
  routing?: ClefRoutingAnswer;
};

// A matched requirement whose rule asks Clef a question set.
type ClefBackedRequirement = {
  bundleId: string;
  bundleVersion: number;
  requirementId: string;
  questionSet: string;
  questions: ClefQuestion[];
};

// Spec "Clef": one call per decision, with the routing question in it when one is given. No call (null)
// when no matched requirement uses Clef and no routing is asked. Never throws, as `Clef.ask` never does.

/** Asks Clef once for every matched Clef-backed requirement's questions, plus any routing question. */
export async function askClef(
  matches: readonly RouteMatch[],
  activity: ActivityRequest,
  clef: Clef,
  routing?: ClefRoutingQuestion,
): Promise<ClefReadings | null> {
  const backed = clefBackedRequirements(matches);
  if (backed.length === 0 && !routing) return null;

  const { questions, wireId } = questionsToSend(backed);
  const askedAt = new Date().toISOString();
  const answer = await clef.ask({
    state: clefState(activity),
    questions,
    ...(routing ? { routing } : {}),
  });
  const answeredAt = new Date().toISOString();
  const call: ClefCall = {
    model: answer.ok ? answer.model : clef.model,
    status: answer.ok ? "answered" : answer.reason,
    ...(answer.ok ? {} : { detail: answer.detail }),
    askedAt,
    answeredAt,
  };

  const readings = new Map<string, ClefReading>();
  for (const req of backed) {
    const facts: Facts = {};
    for (const q of req.questions) {
      const score = answer.ok ? answer.scores[wireId(req.bundleId, q)] : undefined;
      if (score !== undefined) facts[q.id] = score;
    }
    const missing = req.questions.filter((q) => !(q.id in facts)).map((q) => q.id);
    const { requirementId: _, ...about } = req;
    const evidence: ClefEvidence = { ...about, ...call, scores: facts };
    const problem = !answer.ok
      ? `${clefFailureText(answer.reason)}: ${answer.detail}`
      : missing.length > 0
        ? `Clef gave no score for ${missing.join(", ")}`
        : undefined;
    readings.set(bundleKey(req.bundleId, req.requirementId), {
      facts,
      evidence,
      ...(problem ? { problem } : {}),
    });
  }
  return {
    readingFor: (bundleId, requirementId) => readings.get(bundleKey(bundleId, requirementId)),
    ...(routing ? { routing: routingAnswer(routing, answer, call) } : {}),
  };
}

// An id scoped to one bundle, as a map key.
function bundleKey(bundleId: string, id: string): string {
  return JSON.stringify([bundleId, id]);
}

// An answer with no routing part is treated like Clef being unavailable: the activity stays unknown.
function routingAnswer(
  question: ClefRoutingQuestion,
  answer: ClefAnswer,
  call: ClefCall,
): ClefRoutingAnswer {
  if (!answer.ok) return { question, ...call };
  if (!answer.routing)
    return { question, ...call, status: "unavailable", detail: "Clef gave no routing answer" };
  return { question, ...call, ...answer.routing };
}

function clefBackedRequirements(matches: readonly RouteMatch[]): ClefBackedRequirement[] {
  return matches.flatMap(({ rule, requirementIds }) => {
    const { bundle, version } = rule.stored;
    return requirementIds.flatMap((requirementId): ClefBackedRequirement[] => {
      const requirement = bundle.requirements[requirementId];
      if (!requirement?.uses_clef || !requirement.clef) return [];
      const questions = bundle.clef_questions?.[requirement.clef] ?? [];
      return [
        {
          bundleId: bundle.id,
          bundleVersion: version,
          requirementId,
          questionSet: requirement.clef,
          questions,
        },
      ];
    });
  });
}

// Questions go to Clef by their own id, so the same question in two bundles is asked once. Should two
// bundles use one id for different text, the later one is sent as `<id>.<bundleId>` so neither is lost.
function questionsToSend(backed: readonly ClefBackedRequirement[]): {
  questions: ClefScoreQuestion[];
  wireId: (bundleId: string, question: ClefQuestion) => string;
} {
  const byWireId = new Map<string, string>();
  const chosen = new Map<string, string>();
  for (const { bundleId, questions } of backed) {
    for (const q of questions) {
      const id = byWireId.has(q.id) && byWireId.get(q.id) !== q.text ? `${q.id}.${bundleId}` : q.id;
      byWireId.set(id, q.text);
      chosen.set(bundleKey(bundleId, q.id), id);
    }
  }
  return {
    questions: [...byWireId].map(([id, text]) => ({ id, text })),
    wireId: (bundleId, q) => chosen.get(bundleKey(bundleId, q.id)) ?? q.id,
  };
}

// Clef reads the activity's free text; it gets the intent and context, never the caller's IDs.
function clefState(activity: ActivityRequest): unknown {
  return { intent: intentOf(activity), context: activity.context };
}
