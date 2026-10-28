import type { Outcome } from "../../decisions/outcome.ts";
import { errorMessage } from "../error-message.ts";
import type { EngineVerdict, RuleVerdict } from "./engine-client.ts";
import type { SailExtensionContext } from "../sail-contract.ts";

// The Review hook a modified Sail adds to the extension context. Stock Sail has none, so it is
// optional here, and a missing hook turns Review into Block.

/**
 * What the host shows the reviewer: the rule that asked for review, its score and the action.
 * `ruleId` and `score` are absent when no rule scored (engine unreachable, rules refused, bad key).
 */
export type ReviewDetails = {
  /** `<rule set id>/<rule id>`. */
  ruleId?: string;
  score?: number;
  message: string;
  activity: unknown;
  /**
   * When the check stops waiting, in epoch ms. An answer after it is ignored and the message is
   * blocked, so the host can close its dialog then. Optional so hosts written before it still type.
   */
  deadline?: number;
};

/** The reviewer's choice, with an optional note. */
export type ReviewAnswer = { outcome: Exclude<Outcome, "Review">; note?: string };

/** Asks a person to Allow or Block an action the rules sent to Review. */
export type ReviewHook = (details: ReviewDetails) => Promise<ReviewAnswer>;

/** The context the check receives: Sail's, plus the Review hook when the host has one. */
export type GovernanceContext = SailExtensionContext & { requestReview?: ReviewHook };

/** What the check does with a message once the engine and any reviewer have had their say. */
export type Settled = { allow: true } | { allow: false; reason: RuleVerdict };

/** The check's deadline: when it is, whether it has passed, and a promise that resolves then. */
export type Deadline = { at: number; passed: () => boolean; expiry: Promise<"expired"> };

// Blocks with the verdict's rule and score, and `suffix` added to its message.
function block({ ruleId, score, message }: RuleVerdict, suffix = ""): Settled {
  return { allow: false, reason: { ruleId, score, message: `${message}${suffix}` } };
}

/**
 * Turns the engine's verdict into Allow or Block. Review asks the host's reviewer, and becomes
 * Block when the host has no hook, the hook fails, or no answer comes before the deadline.
 */
export async function settleVerdict(
  verdict: EngineVerdict,
  activity: unknown,
  requestReview: ReviewHook | undefined,
  deadline: Deadline,
): Promise<Settled> {
  const { outcome, ruleId, score, message } = verdict;
  if (outcome === "Allow") return { allow: true };
  if (outcome === "Block") return block(verdict);
  if (!requestReview) return block(verdict, " Blocked: Sail has no review step.");
  // Don't open a review no answer could arrive in time for, e.g. after a slow engine call.
  if (deadline.passed()) return block(verdict, " Blocked: review timed out.");
  try {
    const details: ReviewDetails = {
      ...(ruleId === null ? {} : { ruleId }),
      ...(score === null ? {} : { score }),
      message,
      activity,
      deadline: deadline.at,
    };
    const answer = await Promise.race([requestReview(details), deadline.expiry]);
    if (answer === "expired") return block(verdict, " Blocked: review timed out.");
    if (answer.outcome === "Allow") return { allow: true };
    const note = answer.note?.trim() ? ` ${answer.note.trim()}` : "";
    return block(verdict, ` Blocked in review.${note}`);
  } catch (error) {
    return block(verdict, ` Blocked: review failed (${errorMessage(error)}).`);
  }
}
