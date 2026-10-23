import { afterEach, expect, test } from "bun:test";
import {
  ar02,
  bundleId,
  stopConverterEngine,
} from "../../rule-bundles/converter/converter-test-engine.ts";
import { checkGemaraDocument } from "../../write-rules/check-gemara/check-gemara.ts";
import type { Decision } from "../decide/decision.ts";
import { chat, questionSet, startWithChatRule } from "./clef-test-engine.ts";

// Seam A: what a Clef-backed decision's Gemara evaluation log records about Clef.

afterEach(stopConverterEngine);

/** The assessment log for the chat requirement. */
function chatAssessment(body: Decision): unknown {
  return body.evaluationLog.evaluations[0]?.["assessment-logs"].find(
    (log) => log.requirement["entry-id"] === ar02,
  );
}

test("the log records the Clef question set and version, model and scores, and stays valid Gemara", async () => {
  const { e } = await startWithChatRule({
    model: "clef-flash",
    scores: { trade_instruction: 0.96, order_request: 0.93 },
  });

  const body = await chat(e, "Buy 10k VOD now");

  expect(await checkGemaraDocument(body.evaluationLog)).toEqual([]);
  expect(chatAssessment(body)).toMatchObject({
    result: "Failed",
    applicability: ["fdc3.chat.message"],
    steps: ["route:lookup", `clef:${questionSet}`, `cel:${ar02}`],
    "steps-executed": 3,
    evidence: [
      { type: "RuleBundle" },
      {
        id: "clef",
        type: "ClefScores",
        payload: {
          questionSet,
          bundleId,
          bundleVersion: 1,
          model: "clef-flash",
          status: "answered",
          scores: { trade_instruction: 0.96, order_request: 0.93 },
          questions: [{ id: "trade_instruction" }, { id: "order_request" }],
        },
      },
    ],
  });
});

test("the log of a Clef timeout records it and stays valid Gemara", async () => {
  const { e } = await startWithChatRule({ mode: "timeout", model: "clef-flash" });

  const body = await chat(e, "Morning all");

  expect(await checkGemaraDocument(body.evaluationLog)).toEqual([]);
  expect(chatAssessment(body)).toMatchObject({
    result: "Needs Review",
    "confidence-level": "Undetermined",
    message: expect.stringContaining("Clef timed out"),
    evidence: [
      { type: "RuleBundle" },
      { type: "ClefScores", payload: { status: "timeout", model: "clef-flash", scores: {} } },
    ],
  });
});
