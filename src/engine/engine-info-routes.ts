import type { EngineRoute } from "./engine-routes.ts";

/** `GET /engines/{engineId}`: engine ID, version, live bundle count and Clef model. */
export const engineInfoRoutes: EngineRoute[] = [
  {
    method: "GET",
    path: "",
    handle(_req, { config, deps }) {
      return Response.json({
        engineId: config.engineId,
        version: config.version,
        liveBundleCount: deps.ruleStore.liveBundleCount(),
        // The model the running Clef client is pinned to, so it can't drift from what decisions use.
        clefModel: deps.clef.model,
      });
    },
  },
];
