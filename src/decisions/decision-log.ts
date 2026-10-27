import type { Database } from "bun:sqlite";
import type { Decision } from "./decide.ts";

/** Append-only log of decisions: one row per decision, the basic audit trail. */
export type DecisionLog = {
  /** Stores a new decision. Throws if its id is already stored: a decision is never overwritten. */
  save: (decision: Decision) => void;
  /** One decision by id, or null. */
  get: (decisionId: string) => Decision | null;
};

// A new table rather than a change to the old `decisions` one: rows there name stored rule sets and
// the outcome Approve, and the log is append-only, so old rows stay as they were.
const schema = `
CREATE TABLE IF NOT EXISTS decision_log (
  decision_id TEXT PRIMARY KEY,
  rules_hash  TEXT NOT NULL,
  outcome     TEXT NOT NULL CHECK (outcome IN ('Allow', 'Review', 'Block')),
  decided_at  TEXT NOT NULL,
  body        TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS decision_log_no_update BEFORE UPDATE ON decision_log
  BEGIN SELECT RAISE(ABORT, 'decision_log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS decision_log_no_delete BEFORE DELETE ON decision_log
  BEGIN SELECT RAISE(ABORT, 'decision_log is append-only'); END;
`;

/** A decision log on a bun:sqlite database. Creates its table if missing. */
export function createSqliteDecisionLog(db: Database): DecisionLog {
  db.exec(schema);
  const insert = db.query(
    "INSERT INTO decision_log (decision_id, rules_hash, outcome, decided_at, body) VALUES (?, ?, ?, ?, ?)",
  );
  const byId = db.query<{ body: string }, [string]>(
    "SELECT body FROM decision_log WHERE decision_id = ?",
  );

  return {
    save(decision) {
      insert.run(
        decision.decisionId,
        decision.rulesHash,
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
