import { decisionRoutes } from "../decisions/decide/decision-routes.ts";
import { gemaraIngestRoutes } from "../rule-bundles/ingest/gemara-ingest-routes.ts";
import { ruleStoreRoutes } from "../rule-bundles/store/rule-store-routes.ts";
import { engineInfoRoutes } from "./engine-info-routes.ts";
import type { EngineRoute } from "./engine-routes.ts";

/**
 * Every feature's routes, served under `/engines/{engineId}`.
 * A new feature exports its own `EngineRoute[]` and spreads it in here.
 */
export const featureRoutes: EngineRoute[] = [
  ...engineInfoRoutes,
  ...ruleStoreRoutes,
  ...gemaraIngestRoutes,
  ...decisionRoutes,
];
