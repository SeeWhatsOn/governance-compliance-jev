import { expect, test } from "bun:test";
import { agent, broadcast, raiseIntent, ruleSet, setup } from "./check-test-harness.ts";
import { RULE_SETS_KEY } from "../stored-settings.ts";

// Which messages the check looks at, and which rules it sends for them.

test("an unwatched message goes straight to Sail without asking the engine", async () => {
  const { wrapped, forwarded, engineCalls } = setup({});
  const heartbeat = { type: "heartbeatAcknowledgementRequest" };

  await wrapped.receive(heartbeat, agent);

  expect(forwarded).toEqual([heartbeat]);
  expect(engineCalls).toEqual([]);
});

test("only enabled sets whose watch matches send rules; empty lists match anything", async () => {
  const { wrapped, engineCalls } = setup({
    sets: [
      ruleSet("other-app", { sourceAppIds: ["someone-else"] }, ["r-app"]),
      ruleSet("this-intent", { intents: ["demo.SubmitOrders"] }, ["r-intent"]),
      ruleSet("other-intent", { intents: ["demo.ViewChart"] }, ["r-other-intent"]),
      ruleSet("order-context", { contextTypes: ["fdc3.order"] }, ["r-context"]),
      ruleSet(
        "all-three",
        {
          sourceAppIds: ["ai-portfolio-assistant"],
          intents: ["demo.SubmitOrders"],
          contextTypes: ["fdc3.order"],
        },
        ["r-all"],
      ),
      { ...ruleSet("off", {}, ["r-off"]), enabled: false },
    ],
  });

  await wrapped.receive(raiseIntent, agent);

  const sent = engineCalls[0]?.body as { rules: { id: string }[] };
  expect(sent.rules.map((rule) => rule.id)).toEqual([
    "this-intent/r-intent",
    "order-context/r-context",
    "all-three/r-all",
  ]);
});

test("a set that lists intents never matches a broadcast", async () => {
  const { wrapped, forwarded, engineCalls } = setup({
    sets: [ruleSet("intents", { intents: ["demo.SubmitOrders"] })],
  });

  await wrapped.receive(broadcast, agent);

  expect(engineCalls).toEqual([]);
  expect(forwarded).toEqual([broadcast]);
});

test("each rule goes to the engine as <set id>/<rule id>, so the same id in two sets is still checked", async () => {
  const { wrapped, forwarded, engineCalls } = setup({
    sets: [ruleSet("one", {}, ["ar01"]), ruleSet("two", {}, ["ar01"])],
  });

  await wrapped.receive(raiseIntent, agent);

  const sent = engineCalls[0]?.body as { rules: { id: string }[] };
  expect(sent.rules.map((rule) => rule.id)).toEqual(["one/ar01", "two/ar01"]);
  expect(forwarded).toEqual([raiseIntent]);
});

test("settings are re-read on every message, so a set turned off stops applying", async () => {
  const { wrapped, engineCalls, stored } = setup({});
  await wrapped.receive(raiseIntent, agent);

  stored[RULE_SETS_KEY] = { all: { ...ruleSet("all", {}), enabled: false } };
  await wrapped.receive(raiseIntent, agent);

  expect(engineCalls).toHaveLength(1);
});
