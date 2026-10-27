import { decisionRoutes } from "../decisions/decision-routes.ts";
import { engineInfoRoutes } from "./engine-info-routes.ts";
import type { EngineRoute } from "./engine-routes.ts";

/**
 * Every feature's routes, served under `/engines/{engineId}`.
 * A new feature exports its own `EngineRoute[]` and spreads it in here.
 */
export const featureRoutes: EngineRoute[] = [...engineInfoRoutes, ...decisionRoutes];
