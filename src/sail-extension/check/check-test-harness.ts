import type { FetchLike } from "./engine-client.ts";
import { wrapWithGovernanceCheck, type GovernanceCheckOptions } from "./governance-check.ts";
import type { ReviewHook } from "./review-hook.ts";
import type {
  FDC3ServerInstance,
  ReceivableMessage,
  SailExtensionStorage,
} from "../sail-contract.ts";
import { ENGINE_SETTINGS_KEY, RULE_SETS_KEY, type StoredRuleSet } from "../stored-settings.ts";

// Test-only: a fake Sail instance and a fake engine behind `fetch`, to drive the check through
// the seam Sail uses, `wrapServer(instance, ctx).receive(message, from)`.

/** The instance id of the app whose messages the tests send: the AI agent. */
export const agent = "agent-instance";
/** The instance id of an app on the agent's channel that listens for `jev.decision`. */
export const listener = "watcher-instance";

/** A message the check posted through Sail, and the instance it went to. */
export type Posted = { message: Record<string, unknown>; to: string };

function fakeInstance() {
  const forwarded: ReceivableMessage[] = [];
  const posted: Posted[] = [];
  const logs: string[] = [];
  const channelContexts: { channelId: string; context: unknown }[] = [];
  const instance: FDC3ServerInstance = {
    async receive(message) {
      forwarded.push(message);
    },
    async post(message, to) {
      posted.push({ message: message as Record<string, unknown>, to });
    },
    createUUID: () => "uuid-1",
    log: (line) => logs.push(line),
    getInstanceDetails: (id) =>
      id === agent ? { appId: "ai-portfolio-assistant", instanceId: id } : undefined,
    getCurrentChannel: (id) => (id === agent || id === listener ? { id: "fdc3.channel.1" } : null),
    getContextListeners: () => [
      {
        appId: "governance-log",
        instanceId: listener,
        channelId: null,
        contextType: "jev.decision",
      },
      { appId: "other", instanceId: "other-instance", channelId: null, contextType: "fdc3.order" },
    ],
    updateChannelContext: (channelId, context) => channelContexts.push({ channelId, context }),
  };
  return { instance, forwarded, posted, logs, channelContexts };
}

function memoryStorage(values: Record<string, unknown>): SailExtensionStorage {
  return {
    get: async <T>(key: string) => (values[key] ?? null) as T | null,
    set: async (key, value) => {
      values[key] = value;
    },
    remove: async (key) => {
      delete values[key];
    },
  };
}

/** A rule set with the given watch lists and rule ids. */
export function ruleSet(
  id: string,
  watch: Partial<StoredRuleSet["file"]["watch"]>,
  ruleIds = ["ar01"],
) {
  return {
    id,
    enabled: true,
    file: {
      name: id,
      rulesHash: `sha256:${"a".repeat(64)}`,
      watch: { sourceAppIds: [], intents: [], contextTypes: [], ...watch },
      rules: ruleIds.map((ruleId) => ({
        id: ruleId,
        controlId: "c01",
        question: `Does it break ${ruleId}?`,
        thresholds: { block: 0.8, review: 0.5 },
      })),
    },
  } satisfies StoredRuleSet;
}

const engineSettings = { engineId: "desk-1", apiKey: "dev-key" };

/** A `/decide` reply naming rule ar01 of the default set "all". */
export function decision(outcome: "Allow" | "Review" | "Block", score: number, message: string) {
  return {
    decisionId: "dec-1",
    engineId: "desk-1",
    rulesHash: `sha256:${"b".repeat(64)}`,
    outcome,
    message,
    correlationId: "req-1",
    decidedAt: "2026-10-27T00:00:00.000Z",
    clef: { model: "clef-fake", status: "answered" },
    rules: [{ ruleId: "all/ar01", controlId: "c01", score, outcome }],
  };
}

type EngineCall = { url: string; headers: Headers; body: unknown };

/** A fake engine: answers every `/decide` with `reply`, and records each call. */
function fakeEngine(reply: (init?: RequestInit) => Response | Promise<Response>) {
  const calls: EngineCall[] = [];
  const fetchFn = async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(input),
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)),
    });
    return reply(init);
  };
  return { fetch: fetchFn as FetchLike, calls };
}

/** A watched `raiseIntentRequest`: the agent submits an order to the order blotter. */
export const raiseIntent = {
  type: "raiseIntentRequest",
  meta: { requestUuid: "req-1", timestamp: "2026-10-27T00:00:00.000Z" },
  payload: {
    intent: "demo.SubmitOrders",
    context: { type: "fdc3.order", id: { ticker: "AAPL" } },
    app: { appId: "order-blotter" },
  },
};

/** A watched `broadcastRequest`: the agent broadcasts an instrument on its channel. */
export const broadcast = {
  type: "broadcastRequest",
  meta: { requestUuid: "req-2", timestamp: "2026-10-27T00:00:00.000Z" },
  payload: { channelId: "fdc3.channel.1", context: { type: "fdc3.instrument" } },
};

type Setup = {
  sets?: StoredRuleSet[];
  engine?: (init?: RequestInit) => Response | Promise<Response>;
  requestReview?: ReviewHook;
  deadlineMs?: number;
};

/** A wrapped fake instance, its fake engine and storage, and what each recorded. */
export function setup({ sets = [ruleSet("all", {})], engine, requestReview, deadlineMs }: Setup) {
  const sail = fakeInstance();
  const fake = fakeEngine(engine ?? (() => Response.json(decision("Allow", 0.1, "Allowed."))));
  const stored: Record<string, unknown> = {
    [RULE_SETS_KEY]: Object.fromEntries(sets.map((set) => [set.id, set])),
    [ENGINE_SETTINGS_KEY]: engineSettings,
  };
  const options: GovernanceCheckOptions = {
    engineBaseUrl: "http://engine.test/",
    fetch: fake.fetch,
    ...(deadlineMs === undefined ? {} : { deadlineMs }),
  };
  const ctx = { storage: memoryStorage(stored), ...(requestReview ? { requestReview } : {}) };
  const wrapped = wrapWithGovernanceCheck(sail.instance, ctx, options);
  return { ...sail, wrapped, engineCalls: fake.calls, stored };
}

/** The `broadcastEvent`s among the posted messages. */
export function decisionEvents(posted: Posted[]) {
  return posted.filter((p) => p.message.type === "broadcastEvent");
}
