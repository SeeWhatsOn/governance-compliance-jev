import type { Database } from "bun:sqlite";
import type { Clef } from "../decisions/clef/clef.ts";
import type { DecisionLogStore } from "../decisions/evidence/decision-log-store.ts";
import type { GemaraConverter } from "../rule-bundles/ingest/gemara-converter.ts";
import type { GemaraSourceStore } from "../rule-bundles/ingest/gemara-source-store.ts";
import type { RuleStore } from "../rule-bundles/store/rule-store.ts";

/**
 * Everything the engine talks to outside its own code. Tests swap these for
 * in-memory SQLite and fakes.
 */
export type EngineDeps = {
  db: Database;
  ruleStore: RuleStore;
  gemaraSources: GemaraSourceStore;
  /** Drafts bundles from validated Gemara (the LLM converter in production). */
  convertGemara: GemaraConverter;
  /** Append-only store of decisions and their Gemara evaluation logs. */
  decisionLog: DecisionLogStore;
  /** Scores free text for Clef-backed requirements; the fake in tests, Workers AI in production. */
  clef: Clef;
};
