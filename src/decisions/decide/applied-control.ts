import type { AppliedControl } from "./decision.ts";
import type { RuleOutcome } from "./evaluate-matches.ts";

/** One applied control as a decision reports it, with its trace back to catalog, policy, owner and approver. */
export function appliedControl({ rule, requirements }: RuleOutcome): AppliedControl {
  return {
    controlId: rule.controlId,
    bundleId: rule.stored.bundleId,
    version: rule.stored.version,
    requirements: Object.fromEntries(requirements.map((r) => [r.requirementId, r.result])),
    catalog: rule.catalog,
    policy: rule.policy,
    owner: rule.stored.controlOwner,
    ...rule.approval,
  };
}
