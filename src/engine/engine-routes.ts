import type { EngineDeps } from "./engine-deps.ts";

/** HTTP methods a feature route can answer. */
export type RouteMethod = "GET" | "POST";

/** What a route handler gets besides the request. */
export type RouteContext = {
  params: Record<string, string>;
  deps: EngineDeps;
};

/** One route a feature adds, at its full path from the root, e.g. "/decide". */
export type EngineRoute = {
  method: RouteMethod;
  path: string;
  /** True when a browser on another origin may call it: answers preflights and adds CORS headers. */
  cors?: boolean;
  handle: (req: Request, ctx: RouteContext) => Response | Promise<Response>;
};

/** The engine's one 404 body, for unknown paths. */
export function notFound(): Response {
  return Response.json({ error: "Not found" }, { status: 404 });
}
