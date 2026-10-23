import type { Database } from "bun:sqlite";
import type { Outcome } from "../cel/worst-outcome.ts";
import type { Decision } from "../decide/decision.ts";

/** Which decisions to list. Every field is optional; set fields combine with AND. */
export type DecisionFilter = {
  /** A control ID the decision's evaluation log evaluated, including the engine's own routing control. */
  controlId?: string;
  outcome?: Outcome;
  /** ISO timestamp; decisions at or after it. */
  from?: string;
  /** ISO timestamp; decisions strictly before it. */
  to?: string;
};

/** Append-only store of decisions and their Gemara evaluation logs. */
export type DecisionLogStore = {
  /** Stores a new decision. Throws if its ID is already stored: a decision is never overwritten. */
  save: (decision: Decision) => void;
  /** One decision by ID, or null. */
  get: (decisionId: string) => Decision | null;
  /** Decisions matching the filter, oldest first. */
  query: (filter: DecisionFilter) => Decision[];
};

// One insert-only row per decision. Outcome and time are columns so decisions can be queried by them.
const schema = `
CREATE TABLE IF NOT EXISTS decisions (
  decision_id    TEXT PRIMARY KEY,
  engine_id      TEXT NOT NULL,
  correlation_id TEXT NOT NULL,
  outcome        TEXT NOT NULL CHECK (outcome IN ('Approve', 'Review', 'Block')),
  decided_at     TEXT NOT NULL,
  body           TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS decisions_no_update BEFORE UPDATE ON decisions
  BEGIN SELECT RAISE(ABORT, 'decisions is append-only'); END;
CREATE TRIGGER IF NOT EXISTS decisions_no_delete BEFORE DELETE ON decisions
  BEGIN SELECT RAISE(ABORT, 'decisions is append-only'); END;
`;

/** A decision log on a bun:sqlite database. Creates its table if missing. */
export function createSqliteDecisionLogStore(db: Database): DecisionLogStore {
  db.exec(schema);
  const insert = db.query(
    "INSERT INTO decisions (decision_id, engine_id, correlation_id, outcome, decided_at, body) VALUES (?, ?, ?, ?, ?, ?)",
  );
  const byId = db.query<{ body: string }, [string]>(
    "SELECT body FROM decisions WHERE decision_id = ?",
  );

  return {
    query(filter) {
      const where: string[] = [];
      const args: string[] = [];
      if (filter.outcome !== undefined) {
        where.push("outcome = ?");
        args.push(filter.outcome);
      }
      // decided_at is always a UTC ISO string from toISOString, so text order is time order.
      if (filter.from !== undefined) {
        where.push("decided_at >= ?");
        args.push(filter.from);
      }
      if (filter.to !== undefined) {
        where.push("decided_at < ?");
        args.push(filter.to);
      }
      if (filter.controlId !== undefined) {
        // Read from the stored log so unknown activities (engine routing control) match too.
        where.push(
          "EXISTS (SELECT 1 FROM json_each(body, '$.evaluationLog.evaluations') WHERE json_extract(value, '$.control.entry-id') = ?)",
        );
        args.push(filter.controlId);
      }
      const sql = `SELECT body FROM decisions ${where.length > 0 ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY decided_at, decision_id`;
      // Written by save from a Decision, so the parse is trusted.
      return db
        .query<{ body: string }, string[]>(sql)
        .all(...args)
        .map((row) => JSON.parse(row.body));
    },
    save(decision) {
      insert.run(
        decision.decisionId,
        decision.engineId,
        decision.correlationId,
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
