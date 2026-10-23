import type { RequirementResult } from "../../rule-bundles/rule-bundle.ts";
import type { Outcome } from "../cel/worst-outcome.ts";
import type { EvaluationLog } from "../evidence/gemara-evaluation-log.ts";
import type { GemaraDocumentRef } from "../routing/live-rules.ts";
import type { RoutedBy } from "../routing/route-activity.ts";
import type { ActorType } from "./actor-type.ts";

// Besides the results, it carries what a reviewer needs to walk the decision back: the Gemara catalog and
// policy, the owner and the approver.

/** One applied control: the bundle version that ran and each requirement's result. */
export type AppliedControl = {
  controlId: string;
  bundleId: string;
  version: number;
  requirements: Record<string, RequirementResult>;
  catalog: GemaraDocumentRef;
  policy: GemaraDocumentRef;
  /** The control owner's email, from the policy's accountable contact. */
  owner: string;
  /** Who approved this bundle version, and when; null only for a bundle stored without approval. */
  approvedBy: string | null;
  approvedAt: string | null;
};

/** One decision, as POST /decisions returns it and GET /decisions/{decisionId} fetches it later. */
export type Decision = {
  decisionId: string;
  engineId: string;
  outcome: Outcome;
  /** Short human reason, e.g. "Blocked by apa-ctl-006-execute-prohibit." */
  message: string;
  correlationId: string;
  decidedAt: string;
  actor: { appId: string; type: ActorType };
  /** How the rules were chosen; null when the activity was unknown and nothing was routed. */
  routedBy: RoutedBy | null;
  applied: AppliedControl[];
  evaluationLog: EvaluationLog;
};
