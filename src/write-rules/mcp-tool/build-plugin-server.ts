import { dirname } from "node:path";

// Builds the MCP server into one file for the plugin. The plugin has no package.json, so nothing is
// installed on the user's machine: every dependency is bundled, and it runs on Node, which more
// tools ship with than Bun. Run with `bun run build:plugin` and commit the result.

const entry = `${import.meta.dir}/start-mcp-server.ts`;

/** Where the plugin manifests expect the built server. */
export const PLUGIN_SERVER = `${import.meta.dir}/../../../plugin/server/mcp-server.js`;

/** Bundles the MCP server for Node into `outfile`. */
export async function buildPluginServer(outfile: string): Promise<void> {
  const result = await Bun.build({
    entrypoints: [entry],
    target: "node",
    format: "esm",
    outdir: dirname(outfile),
    naming: outfile.split("/").pop() ?? "mcp-server.js",
  });
  if (!result.success) throw new AggregateError(result.logs, "Plugin server build failed");
}

if (import.meta.main) {
  await buildPluginServer(PLUGIN_SERVER);
  console.log(`Built ${PLUGIN_SERVER}`);
}
