import { notFound, type EngineRoute } from "../../engine/engine-routes.ts";
import { ingestGemara } from "./ingest-gemara.ts";

const invalidJson = { document: "request", path: "", message: "Body must be JSON" };

/** Gemara ingest: submit Gemara, and read back the Gemara a draft came from. */
export const gemaraIngestRoutes: EngineRoute[] = [
  {
    method: "POST",
    path: "/gemara",
    async handle(req, { deps }) {
      let body: unknown;
      try {
        body = await req.json();
      } catch {
        return Response.json({ errors: [invalidJson] }, { status: 400 });
      }
      // A missing `cue` CLI throws here and becomes a 500: the input may be fine.
      const result = await ingestGemara(deps, body);
      if (result.ok) {
        const { sourceId, drafts, requirements } = result;
        return Response.json({ sourceId, drafts, requirements }, { status: 201 });
      }
      if (result.reason === "invalid")
        return Response.json({ errors: result.errors }, { status: 400 });
      return Response.json({ error: `Conversion failed: ${result.message}` }, { status: 503 });
    },
  },
  {
    method: "GET",
    path: "/rule-bundles/:bundleId/versions/:version/gemara",
    handle(_req, { params, deps }) {
      const source = deps.gemaraSources.sourceOf({
        bundleId: params.bundleId ?? "",
        version: Number(params.version),
      });
      return source ? Response.json(source) : notFound();
    },
  },
];
