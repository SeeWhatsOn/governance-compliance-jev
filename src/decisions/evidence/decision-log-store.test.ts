import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import type { Decision } from "../decide/decision.ts";
import { createSqliteDecisionLogStore } from "./decision-log-store.ts";

const decision: Decision = {
  decisionId: "dec-1",
  engineId: "desk-1",
  outcome: "Block",
  message: "Blocked by apa-ctl-006-execute-prohibit.",
  correlationId: "corr-1",
  decidedAt: "2026-10-23T10:15:00.000Z",
  actor: { appId: "ai-portfolio-assistant", type: "agent" },
  routedBy: "lookup",
  applied: [],
  evaluationLog: {
    metadata: {
      id: "dec-1",
      type: "EvaluationLog",
      "gemara-version": "1.6.0",
      date: "2026-10-23T10:15:00.000Z",
      description: "test",
      author: { id: "engine", name: "Engine", type: "Software", version: "0.0.0" },
      "mapping-references": [],
    },
    target: {
      id: "ai-portfolio-assistant",
      name: "ai-portfolio-assistant",
      type: "Software",
      environment: "desk-1",
    },
    result: "Failed",
    evaluations: [],
  },
};

test("a stored decision is never overwritten", () => {
  const store = createSqliteDecisionLogStore(new Database(":memory:"));
  store.save(decision);

  expect(() => store.save({ ...decision, outcome: "Approve" })).toThrow();
  expect(store.get("dec-1")?.outcome).toBe("Block");
});
