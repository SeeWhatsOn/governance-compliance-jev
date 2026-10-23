import { afterEach, expect, test } from "bun:test";
import {
  ar01,
  ar02,
  blockIntentsDraft,
  bundleId,
  chatDraft,
  chatRequirement,
  gemara,
  listBundles,
  post,
  startConverterEngine as start,
  stopConverterEngine,
  submit,
} from "./converter-test-engine.ts";

// Seam A: drafts the converter's own checks rule out. They are stored, but approve answers 409.

afterEach(stopConverterEngine);

test("a draft that fails its own tests cannot be approved", async () => {
  const { e } = await start(() => {
    const draft = blockIntentsDraft();
    // The LLM wrote a test that disagrees with its own CEL.
    draft.tests.push({
      name: "Agent raises ViewChart is blocked",
      input: { "actor.type": "agent", "intent.name": "ViewChart" },
      expect: "Failed",
    });
    return draft;
  });

  const { drafts } = await submit(e, gemara());
  expect(drafts[0]).toMatchObject({
    approvable: false,
    checks: {
      failures: ['Test "Agent raises ViewChart is blocked" expected Failed but got Passed'],
    },
  });

  const approve = await post(e, `/rule-bundles/${bundleId}/versions/1/approve`, {});
  expect(approve.status).toBe(409);
  expect((await listBundles(e))[0]?.liveVersion).toBeNull();
});

test("a draft whose CEL uses an undeclared input cannot be approved", async () => {
  const { e } = await start(() => {
    const draft = blockIntentsDraft();
    draft.requirement.expression = "context.type == 'fdc3.order' ? 'Failed' : 'Passed'";
    return draft;
  });

  const { drafts } = await submit(e, gemara());

  expect(drafts[0]?.approvable).toBe(false);
  expect(drafts[0]?.checks.failures).toContain(`${ar01}: undeclared variable "context.type"`);
  const approve = await post(e, `/rule-bundles/${bundleId}/versions/1/approve`, {});
  expect(approve.status).toBe(409);
});

test("a Clef-backed requirement without questions cannot be approved", async () => {
  const { e } = await start((request) =>
    request.requirement.id === ar01 ? blockIntentsDraft() : { ...chatDraft(), clefQuestions: [] },
  );

  const { drafts } = await submit(e, gemara([chatRequirement]));

  expect(drafts[0]?.approvable).toBe(false);
  expect(drafts[0]?.checks.failures).toContain(`${ar02}: uses Clef but has no Clef questions`);
});

test("a policy value that differs from its Gemara parameter cannot be approved", async () => {
  const { e } = await start(() => {
    const draft = blockIntentsDraft();
    draft.policy.blocked_intents = ["demo.SubmitOrders", "demo.AmendOrders"];
    return draft;
  });

  const { drafts } = await submit(e, gemara());

  expect(drafts[0]?.approvable).toBe(false);
  expect(drafts[0]?.checks.failures).toEqual([
    `${ar01}: policy.blocked_intents is ["demo.SubmitOrders","demo.AmendOrders"], but Gemara parameter blocked-intents accepts ["demo.SubmitOrders"]`,
  ]);
});

test("a policy key with no Gemara parameter cannot be approved", async () => {
  const { e } = await start(() => {
    const draft = blockIntentsDraft();
    draft.policy.max_orders = 3;
    return draft;
  });

  const { drafts } = await submit(e, gemara());

  expect(drafts[0]?.approvable).toBe(false);
  expect(drafts[0]?.checks.failures).toEqual([
    `${ar01}: policy.max_orders is not a Gemara parameter of this requirement (it has blocked-intents)`,
  ]);
});

test("a single-value Gemara parameter matches a scalar policy value", async () => {
  const { e } = await start((request) =>
    request.requirement.id === ar01 ? blockIntentsDraft() : chatDraft(),
  );

  const { drafts } = await submit(e, gemara([chatRequirement]));

  // block-above is ["0.9"] in Gemara; the draft's policy.block_above is the number 0.9.
  expect(drafts[0]?.checks.failures).toEqual([]);
});

test("a declaration outside actor, intent, context, facts or policy cannot be approved", async () => {
  const { e } = await start(() => {
    const draft = blockIntentsDraft();
    draft.declarations["user.name"] = "string";
    return draft;
  });

  const { drafts } = await submit(e, gemara());

  expect(drafts[0]?.approvable).toBe(false);
  expect(drafts[0]?.checks.failures).toEqual([
    'Declares "user.name", but inputs must start with actor, intent, context, facts or policy',
  ]);
});

test("actor and intent inputs are limited to what the engine supplies; context stays open", async () => {
  const { e } = await start(() => {
    const draft = blockIntentsDraft();
    draft.declarations["actor.role"] = "string";
    draft.declarations["intent.target_app_id"] = "string";
    draft.declarations["context.instrument.ticker"] = "string";
    return draft;
  });

  const { drafts } = await submit(e, gemara());

  expect(drafts[0]?.checks.failures).toEqual([
    'Declares "actor.role", but the engine only supplies actor.type, actor.app_id, intent.name and intent.target_app_id',
  ]);
});

test("a facts input that is not one of the bundle's Clef questions cannot be approved", async () => {
  const { e } = await start((request) => {
    if (request.requirement.id === ar01) return blockIntentsDraft();
    const draft = chatDraft();
    draft.declarations["facts.urgency"] = "double";
    return draft;
  });

  const { drafts } = await submit(e, gemara([chatRequirement]));

  expect(drafts[0]?.approvable).toBe(false);
  expect(drafts[0]?.checks.failures).toContain(
    'Declares "facts.urgency", but no Clef question in the bundle has id "urgency"',
  );
});
