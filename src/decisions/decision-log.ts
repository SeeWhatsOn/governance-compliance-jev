import type { Database } from "bun:sqlite";
import type { Decision } from "./decide.ts";

/** Append-only log of decisions: one row per decision, the basic audit trail. */
export type DecisionLog = {
  /** Stores a new decision. Throws if its id is already stored: a decision is never overwritten. */
  save: (decision: Decision) => void;
  /** One decision by id, or null. */
  get: (decisionId: string) => Decision | null;
};

const schema = `
CREATE TABLE IF NOT EXISTS decisions (
  decision_id TEXT PRIMARY KEY,
  rule_set_id TEXT NOT NULL,
  outcome     TEXT NOT NULL CHECK (outcome IN ('Approve', 'Review', 'Block')),
  decided_at  TEXT NOT NULL,
  body        TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS decisions_no_update BEFORE UPDATE ON decisions
  BEGIN SELECT RAISE(ABORT, 'decisions is append-only'); END;
CREATE TRIGGER IF NOT EXISTS decisions_no_delete BEFORE DELETE ON decisions
  BEGIN SELECT RAISE(ABORT, 'decisions is append-only'); END;
`;

/** A decision log on a bun:sqlite database. Creates its table if missing. */
export function createSqliteDecisionLog(db: Database): DecisionLog {
  db.exec(schema);
  const insert = db.query(
    "INSERT INTO decisions (decision_id, rule_set_id, outcome, decided_at, body) VALUES (?, ?, ?, ?, ?)",
  );
  const byId = db.query<{ body: string }, [string]>(
    "SELECT body FROM decisions WHERE decision_id = ?",
  );

  return {
    save(decision) {
      insert.run(
        decision.decisionId,
        decision.ruleSetId,
        decision.outcome,
        decision.decidedAt,
        JSON.stringify(decision),
      );
    },
    get(decisionId) {
      const row = byId.get(decisionId);
      // Written by save from a Decision, so the parse is trusted.
      return row ? JSON.parse(row.body) : null;
    },
  };
}
