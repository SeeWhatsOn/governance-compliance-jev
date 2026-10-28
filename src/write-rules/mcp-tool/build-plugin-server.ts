import { dirname } from "node:path";

// Builds the MCP server into one file for the plugin. The plugin has no package.json, so nothing is
// installed on the user's machine: every dependency is bundled, and it runs on Node, which more
// tools ship with than Bun. Run with `bun run build:plugin` and commit the result.

const entry = `${import.meta.dir}/start-mcp-server.ts`;
const repoRoot = `${import.meta.dir}/../../..`;

/** Where the plugin manifests expect the built server. */
export const PLUGIN_SERVER = `${import.meta.dir}/../../../plugin/server/mcp-server.js`;

/** Bundles the MCP server for Node into `outfile`. */
export async function buildPluginServer(outfile: string): Promise<void> {
  const result = await Bun.build({
    entrypoints: [entry],
    target: "node",
    format: "esm",
    // Bundle comments name each module's path from `root`; pinning it to the repo keeps the build the
    // same wherever it's written, so the freshness test can compare it byte for byte.
    root: repoRoot,
    outdir: dirname(outfile),
    naming: outfile.split("/").pop() ?? "mcp-server.js",
  });
  if (!result.success) throw new AggregateError(result.logs, "Plugin server build failed");
  await Bun.write(outfile, sameModulePaths(await Bun.file(outfile).text()));
}

// Bun names each bundled module by its real path, so a linked `node_modules` (shared between
// checkouts) shows up as `../other-checkout/node_modules/...`. Rewrite those comment lines to plain
// `node_modules/...` so every checkout and CI builds the same bytes.
function sameModulePaths(bundle: string): string {
  return bundle.replace(/^\/\/ \S*?node_modules\//gm, "// node_modules/");
}

if (import.meta.main) {
  await buildPluginServer(PLUGIN_SERVER);
  console.log(`Built ${PLUGIN_SERVER}`);
}
