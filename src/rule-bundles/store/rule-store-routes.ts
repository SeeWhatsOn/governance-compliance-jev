import { notFound, type EngineRoute } from "../../engine/engine-routes.ts";
import { isJsonObject } from "../json-object.ts";
import type { StoreRefusal, StoreResult } from "./rule-store.ts";

const refusalStatus: Record<StoreRefusal, { status: number; error: string }> = {
  // Same body as the engine's notFound().
  "not-found": { status: 404, error: "Not found" },
  "not-owner": { status: 403, error: "Only the control's owner can do this" },
  "already-decided": { status: 409, error: "This version has already been approved or rejected" },
  "not-approvable": {
    status: 409,
    error: "This draft failed its compile or test checks and can't be approved",
  },
  "older-than-live": { status: 409, error: "A newer version is already live" },
  "nothing-live": { status: 409, error: "This bundle has no live version to retire" },
};

function badRequest(error: string): Response {
  return Response.json({ error }, { status: 400 });
}

function toResponse(result: StoreResult): Response {
  if (result.ok) return Response.json(result.version);
  const { status, error } = refusalStatus[result.refusal];
  return Response.json({ error }, { status });
}

/** Reads a JSON object body; an empty body reads as `{}`. Null when the body isn't a JSON object. */
async function readObject(req: Request): Promise<Record<string, unknown> | null> {
  const raw = await req.text();
  if (raw.trim() === "") return {};
  try {
    const body: unknown = JSON.parse(raw);
    return isJsonObject(body) ? body : null;
  } catch {
    return null;
  }
}

/** A non-empty trimmed string field, or null. */
function textField(body: Record<string, unknown>, name: string): string | null {
  const value = body[name];
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

/** Version path segment as a positive whole number, or null. */
function versionParam(raw: string | undefined): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Rule bundle REST routes: list, fetch a version, approve, reject, retire. Approve, reject and retire act
 * as the caller (the email behind the API key); the body never names who is acting.
 */
export const ruleStoreRoutes: EngineRoute[] = [
  {
    method: "GET",
    path: "/rule-bundles",
    handle(_req, { deps }) {
      return Response.json({ bundles: deps.ruleStore.listBundles() });
    },
  },
  {
    method: "GET",
    path: "/rule-bundles/:bundleId/versions/:version",
    handle(_req, { params, deps }) {
      const version = versionParam(params.version);
      const found =
        version === null
          ? null
          : deps.ruleStore.getVersion({ bundleId: params.bundleId ?? "", version });
      return found ? Response.json(found) : notFound();
    },
  },
  {
    method: "POST",
    path: "/rule-bundles/:bundleId/versions/:version/approve",
    handle(_req, { params, caller, deps }) {
      const version = versionParam(params.version);
      if (version === null) return notFound();
      return toResponse(
        deps.ruleStore.approve({ bundleId: params.bundleId ?? "", version }, caller),
      );
    },
  },
  {
    method: "POST",
    path: "/rule-bundles/:bundleId/versions/:version/reject",
    async handle(req, { params, caller, deps }) {
      const version = versionParam(params.version);
      if (version === null) return notFound();
      const body = await readObject(req);
      const reason = body && textField(body, "reason");
      if (!reason) return badRequest("Body must be JSON with a non-empty `reason`");
      return toResponse(
        deps.ruleStore.reject({ bundleId: params.bundleId ?? "", version }, caller, reason),
      );
    },
  },
  {
    method: "POST",
    path: "/rule-bundles/:bundleId/retire",
    async handle(req, { params, caller, deps }) {
      const body = await readObject(req);
      if (!body) return badRequest("Body must be empty or JSON with an optional `reason`");
      return toResponse(
        deps.ruleStore.retire(params.bundleId ?? "", caller, textField(body, "reason")),
      );
    },
  },
];
