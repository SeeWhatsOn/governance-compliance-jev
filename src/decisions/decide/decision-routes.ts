import { notFound, type EngineRoute } from "../../engine/engine-routes.ts";
import { isJsonObject } from "../../rule-bundles/json-object.ts";
import { readActivityRequest } from "./activity-request.ts";
import { decideActivity } from "./decide-activity.ts";
import { readDecisionQuery } from "./decision-query.ts";

function badRequest(error: string): Response {
  return Response.json({ error }, { status: 400 });
}

// `POST /decisions` decides on one FDC3 activity; `GET /decisions` lists stored decisions by control,
// outcome and date range; `GET /decisions/{decisionId}` fetches one decision with its evaluation log.

/** The decision routes: decide on an activity, list decisions, fetch one. */
export const decisionRoutes: EngineRoute[] = [
  {
    method: "POST",
    path: "/decisions",
    async handle(req, { config, deps }) {
      let body: unknown;
      try {
        body = JSON.parse(await req.text());
      } catch {
        return badRequest("Body must be JSON");
      }
      if (!isJsonObject(body)) return badRequest("Body must be a JSON object");
      const read = readActivityRequest(body);
      if (!read.ok) return badRequest(read.error);
      return Response.json(await decideActivity(read.request, config, deps));
    },
  },
  {
    method: "GET",
    path: "/decisions",
    handle(req, { deps }) {
      const read = readDecisionQuery(new URL(req.url).searchParams);
      if (!read.ok) return badRequest(read.error);
      // Listed without their evaluation logs to keep the list small; GET /decisions/{id} has the log.
      const decisions = deps.decisionLog
        .query(read.filter)
        .map(({ evaluationLog: _log, ...rest }) => rest);
      return Response.json({ count: decisions.length, decisions });
    },
  },
  {
    method: "GET",
    path: "/decisions/:decisionId",
    handle(_req, { params, deps }) {
      const decision = deps.decisionLog.get(params.decisionId ?? "");
      return decision ? Response.json(decision) : notFound();
    },
  },
];
