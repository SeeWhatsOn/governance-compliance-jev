import type { EngineRoute } from "./engine-routes.ts";

/** `GET /engines/{engineId}`: engine ID, version, rule set count and Clef model. */
export const engineInfoRoutes: EngineRoute[] = [
  {
    method: "GET",
    path: "",
    handle(_req, { config, deps }) {
      return Response.json({
        engineId: config.engineId,
        version: config.version,
        ruleSetCount: deps.ruleSets.count(),
        // The model the running Clef client is pinned to, so it can't drift from what decisions use.
        clefModel: deps.clef.model,
      });
    },
  },
];
