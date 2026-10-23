import type { Database } from "bun:sqlite";
import { clefFromEnv } from "../decisions/clef/clef-from-env.ts";
import { createSqliteDecisionLogStore } from "../decisions/evidence/decision-log-store.ts";
import { createClaudeDrafter } from "../rule-bundles/converter/claude-llm-drafter.ts";
import { createGemaraConverter } from "../rule-bundles/converter/convert-gemara.ts";
import { converterNeedsApiKey } from "../rule-bundles/ingest/gemara-converter.ts";
import { createGemaraSourceStore } from "../rule-bundles/ingest/gemara-source-store.ts";
import { createSqliteRuleStore } from "../rule-bundles/store/sqlite-rule-store.ts";
import type { EngineDeps } from "./engine-deps.ts";
import type { EngineEnv } from "./engine-config.ts";

// Shared by index.ts and the e2e suite, so the e2e run wires the engine exactly as production does.

/** The production deps on `db`: real stores, the Claude converter and the Workers AI Clef, plus startup warnings. */
export function depsFromEnv(
  env: EngineEnv,
  db: Database,
): { deps: EngineDeps; warnings: string[] } {
  // The Workers AI Clef when Cloudflare credentials are set; otherwise Clef-backed rules give Review.
  const { clef, warning: clefWarning } = clefFromEnv(env);
  const ruleStore = createSqliteRuleStore(db);
  // Without an Anthropic key there is no LLM, so ingest validates and answers 503.
  const apiKey = env.ANTHROPIC_API_KEY?.trim();
  const convertGemara = apiKey
    ? createGemaraConverter({
        drafter: createClaudeDrafter({ apiKey, model: env.CONVERTER_MODEL?.trim() || undefined }),
        ruleStore,
      })
    : converterNeedsApiKey;
  const warnings = [
    ...(clefWarning ? [clefWarning] : []),
    ...(apiKey ? [] : ["ANTHROPIC_API_KEY is not set: POST /gemara will answer 503"]),
  ];
  return {
    deps: {
      db,
      ruleStore,
      gemaraSources: createGemaraSourceStore(db),
      convertGemara,
      decisionLog: createSqliteDecisionLogStore(db),
      clef,
    },
    warnings,
  };
}
