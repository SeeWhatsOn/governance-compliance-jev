import { notFound, type EngineRoute } from "../engine/engine-routes.ts";
import { checkGemaraDocuments } from "../write-rules/check-gemara/check-gemara.ts";
import { convertGemara } from "./convert-gemara.ts";
import { isJsonObject, type JsonObject } from "./json-object.ts";
import type { RuleSet } from "./rule-set.ts";

function badRequest(body: unknown): Response {
  return Response.json(body, { status: 400 });
}

// The upload body: `{ name?, documents: [Gemara, ...] }`.
function readUpload(body: unknown): { name: string; documents: JsonObject[] } | string {
  if (!isJsonObject(body)) return "Body must be a JSON object";
  const { name, documents } = body;
  if (!Array.isArray(documents) || documents.length === 0)
    return "documents must be a list of Gemara documents";
  if (!documents.every(isJsonObject)) return "Each document must be a JSON object";
  const named = typeof name === "string" && name.trim() !== "" ? name.trim() : "Untitled rule set";
  return { name: named, documents };
}

// `POST /rule-sets` checks the Gemara, converts it to Jev rules and saves them under a new UUID.
// `GET /rule-sets/{ruleSetId}` reads one back, so a person can check the rules before using them.

/** Upload Gemara as a new rule set, and read a rule set by its UUID. */
export const ruleSetRoutes: EngineRoute[] = [
  {
    method: "POST",
    path: "/rule-sets",
    async handle(req, { caller, deps }) {
      let body: unknown;
      try {
        body = await req.json();
      } catch {
        return badRequest({ error: "Body must be JSON" });
      }
      const upload = readUpload(body);
      if (typeof upload === "string") return badRequest({ error: upload });

      // A missing `cue` CLI throws here and becomes a 500: the input may be fine.
      const errors = await checkGemaraDocuments(upload.documents);
      if (errors.length > 0) return badRequest({ errors });
      const conversion = convertGemara(upload.documents);
      if (!conversion.ok) return badRequest({ error: conversion.error });

      const ruleSet: RuleSet = {
        id: crypto.randomUUID(),
        name: upload.name,
        createdAt: new Date().toISOString(),
        createdBy: caller,
        rules: conversion.rules,
        manual: conversion.manual,
        gemara: upload.documents,
      };
      deps.ruleSets.save(ruleSet);
      const { id, name, rules, manual } = ruleSet;
      return Response.json({ ruleSetId: id, name, rules, manual }, { status: 201 });
    },
  },
  {
    method: "GET",
    path: "/rule-sets/:ruleSetId",
    handle(_req, { params, deps }) {
      const ruleSet = deps.ruleSets.get(params.ruleSetId ?? "");
      return ruleSet ? Response.json(ruleSet) : notFound();
    },
  },
];
