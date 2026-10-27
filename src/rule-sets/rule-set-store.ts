import type { Database } from "bun:sqlite";
import type { RuleSet } from "./rule-set.ts";

/** Saved rule sets by UUID. A rule set is never changed: a new upload makes a new one. */
export type RuleSetStore = {
  /** Saves a new rule set. Throws if its id is already stored. */
  save: (ruleSet: RuleSet) => void;
  /** One rule set by id, or null. */
  get: (id: string) => RuleSet | null;
  count: () => number;
};

// Insert-only, so a decision's rule set id always points at the exact rules it ran.
const schema = `
CREATE TABLE IF NOT EXISTS rule_sets (
  id         TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  body       TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS rule_sets_no_update BEFORE UPDATE ON rule_sets
  BEGIN SELECT RAISE(ABORT, 'rule_sets is append-only'); END;
`;

/** A rule set store on a bun:sqlite database. Creates its table if missing. */
export function createSqliteRuleSetStore(db: Database): RuleSetStore {
  db.exec(schema);
  const insert = db.query("INSERT INTO rule_sets (id, created_at, body) VALUES (?, ?, ?)");
  const byId = db.query<{ body: string }, [string]>("SELECT body FROM rule_sets WHERE id = ?");
  const total = db.query<{ n: number }, []>("SELECT count(*) AS n FROM rule_sets");

  return {
    save(ruleSet) {
      insert.run(ruleSet.id, ruleSet.createdAt, JSON.stringify(ruleSet));
    },
    get(id) {
      const row = byId.get(id);
      // Written by save from a RuleSet, so the parse is trusted.
      return row ? JSON.parse(row.body) : null;
    },
    count() {
      return total.get()?.n ?? 0;
    },
  };
}
