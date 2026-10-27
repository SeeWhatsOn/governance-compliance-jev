import { activeRules } from "./active-rules.ts";
import { blockMessage } from "./block-reply.ts";
import { askEngine, type FetchLike } from "./engine-client.ts";
import { settleVerdict, type Expiry, type GovernanceContext } from "./review-hook.ts";
import { applyExtensions, type FDC3ServerInstance } from "../sail-contract.ts";
import { readEngineSettings, readRuleSets } from "../stored-settings.ts";
import { watchedActivity } from "./watched-activity.ts";

// The check behind `wrapServer`: each watched message waits for the engine (and a reviewer, on
// Review) before Sail's handlers see it. Settings are re-read from storage on every message, as
// the extension contract requires, so edits in the settings screen apply to the next message.

/**
 * How long a checked message may wait, from arrival to Allow or Block, engine call and review
 * included. The app's FDC3 call gives up first otherwise: an app's `broadcast` waits 10 s for its
 * response (fdc3-get-agent's default message exchange timeout, which Sail doesn't override), so
 * 8 s leaves 2 s for the reply to travel back through Sail. `raiseIntent` waits longer (100 s).
 */
export const CHECK_DEADLINE_MS = 8_000;

/** Where the engine is, plus test seams for `fetch` and the deadline. */
export type GovernanceCheckOptions = {
  /** The engine's root URL; `/decide` is `engines/{id}/decide` under it. */
  engineBaseUrl: string;
  fetch?: FetchLike;
  deadlineMs?: number;
};

/** A deadline that both aborts the engine call and ends a review wait. */
function startDeadline(ms: number) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expiry: Expiry = new Promise((resolve) => {
    timer = setTimeout(() => {
      controller.abort(new Error(`no answer within ${ms} ms`));
      resolve("expired");
    }, ms);
  });
  return { signal: controller.signal, expiry, stop: () => clearTimeout(timer) };
}

/** Wraps Sail's instance so watched messages are checked by the engine before Sail handles them. */
export function wrapWithGovernanceCheck(
  instance: FDC3ServerInstance,
  ctx: GovernanceContext,
  options: GovernanceCheckOptions,
): FDC3ServerInstance {
  const fetchFn: FetchLike = options.fetch ?? ((url, init) => fetch(url, init));
  const deadlineMs = options.deadlineMs ?? CHECK_DEADLINE_MS;

  async function receive(message: Parameters<FDC3ServerInstance["receive"]>[0], from: string) {
    const sourceAppId = instance.getInstanceDetails(from)?.appId ?? "unknown-app";
    const watched = watchedActivity(message, sourceAppId);
    if (!watched) return instance.receive(message, from);

    const active = activeRules(await readRuleSets(ctx.storage), watched);
    if (active.kind === "none") return instance.receive(message, from);
    if (active.kind === "duplicateIds") {
      instance.log(
        `[jev] Not checked: rule ids ${active.ruleIds.join(", ")} appear in more than one ` +
          `active rule set. Turn one set off or rename the rules.`,
      );
      return instance.receive(message, from);
    }

    const deadline = startDeadline(deadlineMs);
    try {
      const verdict = await askEngine({
        engineBaseUrl: options.engineBaseUrl,
        settings: await readEngineSettings(ctx.storage),
        rules: active.rules,
        activity: watched.activity,
        fetch: fetchFn,
        signal: deadline.signal,
      });
      const settled = await settleVerdict(
        verdict,
        watched.activity,
        ctx.requestReview,
        deadline.expiry,
      );
      if (settled.allow) return instance.receive(message, from);
      instance.log(
        `[jev] Blocked ${watched.activity.kind} from ${sourceAppId}: ${settled.reason.message}`,
      );
      return blockMessage(instance, watched, from, settled.reason);
    } finally {
      deadline.stop();
    }
  }

  return applyExtensions(instance, { receive });
}
