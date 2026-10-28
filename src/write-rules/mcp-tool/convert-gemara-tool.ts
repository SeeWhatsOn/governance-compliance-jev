import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { checkGemaraDocuments } from "../check-gemara/check-gemara";
import { convertGemara } from "../../rules/convert-gemara.ts";
import { splitWatchByKind, suggestWatch } from "../../rules/convert-gemara-watch.ts";
import type { JsonObject } from "../../rules/json-object.ts";
import type { ManualRequirement } from "../../rules/rule-set.ts";
import type { RulesFile } from "../../rules/rules-file.ts";
import { rulesHash } from "../../rules/rules-hash.ts";

/** A rules file with the Manual requirements set aside, or why the Gemara could not become one. */
export type RulesFileConversion =
  | { ok: true; rulesFile: RulesFile; manual: ManualRequirement[] }
  | { ok: false; error: string };

/** Converts schema-valid Gemara to a rules file: the Jev rules, their hash and a suggested watch list. */
export async function convertGemaraToRulesFile(
  name: string,
  documents: readonly JsonObject[],
): Promise<RulesFileConversion> {
  const conversion = convertGemara(documents);
  if (!conversion.ok) return conversion;
  const { rules, manual } = conversion;
  return {
    ok: true,
    rulesFile: { name, rulesHash: await rulesHash(rules), watch: suggestWatch(documents), rules },
    manual,
  };
}

// Same documents list `check_gemara` takes, so checked Gemara passes straight through.
const convertGemaraShape = {
  name: z.string().trim().min(1),
  documents: z.array(z.record(z.string(), z.unknown())).min(1),
};

function errorResult(body: unknown): CallToolResult {
  return { isError: true, content: [{ type: "text", text: JSON.stringify(body, null, 2) }] };
}

/**
 * Registers `convert_gemara`. It checks the Gemara and converts it in-process, with no engine call:
 * the rules travel with each check, so the result is a file the user pastes into Sail.
 */
export function registerConvertGemaraTool(server: McpServer): void {
  server.registerTool(
    "convert_gemara",
    {
      title: "Convert Gemara to a rules file",
      description:
        "Check Gemara documents (at least one ControlCatalog, optionally a Policy with its values) and convert each " +
        "assessment requirement to a Jev rule. Returns the rules file to paste into the Sail settings screen, with a " +
        "suggested watch list, or isError with the problems to fix. When the watch names both intents and context " +
        "types it returns two rules files, one watching each, to paste as two rule sets.",
      inputSchema: convertGemaraShape,
    },
    async ({ name, documents }): Promise<CallToolResult> => {
      const errors = await checkGemaraDocuments(documents);
      if (errors.length > 0) return errorResult({ errors });
      const result = await convertGemaraToRulesFile(name, documents);
      if (!result.ok) return errorResult({ error: result.error });
      const rulesFiles = splitWatchByKind(result.rulesFile);
      const content: CallToolResult["content"] = rulesFiles.map((file) => ({
        type: "text",
        text: JSON.stringify(file, null, 2),
      }));
      if (result.manual.length > 0) {
        const ids = result.manual.map((requirement) => requirement.id).join(", ");
        content.push({ type: "text", text: `Manual, not in the rules file: ${ids}` });
      }
      return { content, structuredContent: { rulesFiles } };
    },
  );
}
