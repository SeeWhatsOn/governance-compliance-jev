import { afterEach, expect, test } from "bun:test";
import catalog from "../examples/gemara/min-ctl-006-control-catalog.json" with { type: "json" };
import policy from "../examples/gemara/min-ctl-006-policy.json" with { type: "json" };
import { type CallResult, closeClients, connect, errorsOf, textOf } from "./mcp-test-client";
import { chatRuleId, demoRulesFile, ordersRuleId } from "../../../tests/e2e/e2e-gemara.ts";
import { registerConvertGemaraTool } from "./convert-gemara-tool.ts";
import { type RulesFile, rulesFileSchema } from "../../rules/rules-file.ts";

afterEach(closeClients);

async function convert(args: Record<string, unknown>) {
  const mcp = await connect(registerConvertGemaraTool);
  return mcp.callTool({ name: "convert_gemara", arguments: args });
}

// The rules files a successful conversion hands back, each checked against the schema.
function filesOf(result: CallResult): RulesFile[] {
  const { rulesFiles } = result.structuredContent as { rulesFiles: unknown[] };
  return rulesFiles.map((file) => rulesFileSchema.parse(file));
}

// The one rules file a conversion with only one kind of watched action hands back.
function onlyFileOf(result: CallResult): RulesFile {
  const files = filesOf(result);
  expect(files).toHaveLength(1);
  return files[0]!;
}

test("convert_gemara turns checked Gemara into a rules file that passes the schema", async () => {
  const result = await convert({ name: "Portfolio assistant", documents: [catalog, policy] });

  expect(result.isError).toBeFalsy();
  const file = onlyFileOf(result);
  expect(file.name).toBe("Portfolio assistant");
  expect(file.rules).toEqual([
    {
      id: "apa-ctl-006-execute-prohibit.ar01",
      controlId: "apa-ctl-006-execute-prohibit",
      question: expect.stringContaining("demo.SubmitOrders"),
      thresholds: { block: 0.8, review: 0.5 },
    },
  ]);
});

test("the rules hash names the rules: same Gemara, same hash; a changed rule, a new hash", async () => {
  const hashOf = async (documents: unknown[]) =>
    onlyFileOf(await convert({ name: "Hash", documents })).rulesHash;
  const changed = structuredClone(policy);
  changed.adherence["assessment-plans"][0]!.parameters[0]!["accepted-values"] = ["demo.Other"];

  const first = await hashOf([catalog, policy]);

  expect(await hashOf([catalog, policy])).toBe(first);
  expect(await hashOf([catalog, changed])).not.toBe(first);
});

test("the watch list is suggested from the policy scope and the FDC3 names in the requirements", async () => {
  const result = await convert({ name: "Portfolio assistant", documents: [catalog, policy] });

  // Of the policy's in-scope technologies, only the assistant is named by the requirement.
  expect(onlyFileOf(result).watch).toEqual({
    sourceAppIds: ["ai-portfolio-assistant"],
    intents: ["demo.SubmitOrders"],
    contextTypes: [],
  });
});

test("watching intents and context types gives two rules files, since a broadcast has no intent", async () => {
  const chat = structuredClone(catalog);
  chat.controls[0]!["assessment-requirements"][0]!.text =
    "The AI Portfolio Assistant MUST NOT broadcast fdc3.chat.message contexts that tell someone to buy a security.";

  // The policy blocks demo.SubmitOrders, so these documents name an intent and a context type.
  const result = await convert({ name: "Chat", documents: [chat, policy] });

  const files = filesOf(result);
  expect(files.map((file) => [file.name, file.watch])).toEqual([
    [
      "Chat (intents)",
      {
        sourceAppIds: ["ai-portfolio-assistant"],
        intents: ["demo.SubmitOrders"],
        contextTypes: [],
      },
    ],
    [
      "Chat (context types)",
      {
        sourceAppIds: ["ai-portfolio-assistant"],
        intents: [],
        contextTypes: ["fdc3.chat.message"],
      },
    ],
  ]);
  expect(files[0]!.rules).toEqual(files[1]!.rules);
  expect(files[0]!.rulesHash).toBe(files[1]!.rulesHash);
});

test("the demo Gemara the smoke script runs converts to a rules file with both demo rules", async () => {
  const file = rulesFileSchema.parse(await demoRulesFile());

  expect(file.rules.map((rule) => rule.id)).toEqual([ordersRuleId, chatRuleId]);
  expect(file.watch.sourceAppIds).toEqual(["ai-portfolio-assistant"]);
});

test("requirements the policy marks Manual are named in the reply, outside the rules file", async () => {
  const twoRequirements = structuredClone(catalog);
  const requirements = twoRequirements.controls[0]!["assessment-requirements"];
  requirements.push({ ...requirements[0]!, id: "apa-ctl-006-execute-prohibit.ar02" });
  const withManual = structuredClone(policy);
  const plan = withManual.adherence["assessment-plans"][0]!;
  withManual.adherence["assessment-plans"].push({
    ...plan,
    id: "ap-manual",
    // Parameter ids must be unique across the policy, so the copy gets its own.
    parameters: plan.parameters.map((parameter) => ({ ...parameter, id: "manual-values" })),
    "requirement-id": "apa-ctl-006-execute-prohibit.ar02",
    "evaluation-methods": [{ ...plan["evaluation-methods"][0]!, mode: "Manual" }],
  });

  const result = await convert({ name: "Manual", documents: [twoRequirements, withManual] });

  expect(onlyFileOf(result).rules).toHaveLength(1);
  expect(textOf(result)).toContain(
    "Manual, not in the rules file: apa-ctl-006-execute-prohibit.ar02",
  );
});

test("Gemara that fails the schema check comes back as errors to fix, with no rules file", async () => {
  const broken: Record<string, unknown> = structuredClone(catalog);
  delete broken.title;

  const result = await convert({ name: "Broken", documents: [broken] });

  expect(result.isError).toBe(true);
  expect(errorsOf(result).map((error) => error.document)).toContain(0);
});

test("Gemara with no ControlCatalog is refused with the reason", async () => {
  const result = await convert({ name: "Policy only", documents: [policy] });

  expect(result.isError).toBe(true);
  expect(textOf(result)).toContain("Send at least one ControlCatalog");
});
