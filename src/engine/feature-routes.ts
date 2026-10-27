import { decisionRoutes } from "../decisions/decision-routes.ts";
import type { EngineRoute } from "./engine-routes.ts";

/**
 * Every feature's routes, served at the root and behind the API key when one is set.
 * A new feature exports its own `EngineRoute[]` and spreads it in here.
 */
export const featureRoutes: EngineRoute[] = [...decisionRoutes];
