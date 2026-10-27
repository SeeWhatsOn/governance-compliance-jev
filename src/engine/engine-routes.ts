import type { EngineConfig } from "./engine-config.ts";
import type { EngineDeps } from "./engine-deps.ts";

/** HTTP methods a feature route can answer. */
export type RouteMethod = "GET" | "POST";

/** What a route handler gets besides the request. */
export type RouteContext = {
  params: Record<string, string>;
  /** Email of the caller whose API key the request carried. */
  caller: string;
  config: EngineConfig;
  deps: EngineDeps;
};

/**
 * One route a feature adds. `path` is relative to `/engines/{engineId}`:
 * "" is the engine itself, "/decide" becomes `/engines/{engineId}/decide`.
 */
export type EngineRoute = {
  method: RouteMethod;
  path: string;
  /** True when a browser on another origin may call it: answers preflights and adds CORS headers. */
  cors?: boolean;
  handle: (req: Request, ctx: RouteContext) => Response | Promise<Response>;
};

/** The engine's one 404 body, for unknown paths, engine IDs and decisions. */
export function notFound(): Response {
  return Response.json({ error: "Not found" }, { status: 404 });
}
