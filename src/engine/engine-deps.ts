import type { Database } from "bun:sqlite";
import type { Clef } from "../decisions/clef/clef.ts";
import type { DecisionLog } from "../decisions/decision-log.ts";
import type { RuleSetStore } from "../rule-sets/rule-set-store.ts";

/**
 * Everything the engine talks to outside its own code. Tests swap these for
 * in-memory SQLite and fakes.
 */
export type EngineDeps = {
  db: Database;
  /** Saved Jev rule sets by UUID. */
  ruleSets: RuleSetStore;
  /** Append-only log of every decision. */
  decisionLog: DecisionLog;
  /** Scores each rule's question for an action; the fake in tests, Workers AI in production. */
  clef: Clef;
};
