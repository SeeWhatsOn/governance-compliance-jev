import type { Database } from "bun:sqlite";
import type { Clef } from "../decisions/clef/clef.ts";
import type { DecisionLog } from "../decisions/decision-log.ts";

/**
 * Everything the engine talks to outside its own code. Tests swap these for
 * in-memory SQLite and fakes.
 */
export type EngineDeps = {
  db: Database;
  /** Append-only log of every decision. */
  decisionLog: DecisionLog;
  /** Scores each rule's question for an action; the fake in tests, Workers AI in production. */
  clef: Clef;
};
