import { afterAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { buildPluginServer, PLUGIN_SERVER } from "./mcp-tool/build-plugin-server";

// Keeps the ten-factor plugin in step with the source: the committed server bundle, the manifests
// that point at it, and the tools the skill is allowed to call. The chat itself is not tested.

const ROOT = join(import.meta.dir, "../..");
const PLUGIN = join(ROOT, "plugin");
const SKILL = join(PLUGIN, "skills/governance/SKILL.md");
const MANIFESTS = [".claude-plugin/plugin.json", ".cursor-plugin/plugin.json"];
const MARKETPLACES = [".claude-plugin/marketplace.json", ".cursor-plugin/marketplace.json"];

type McpServerEntry = { command: string; args: string[] };
type PluginManifest = { name: string; mcpServers: Record<string, McpServerEntry> };
type Marketplace = { plugins: { name: string; source: string }[] };

const tempDirs: string[] = [];
afterAll(() => Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true }))));

test("the committed plugin server is the build of the current source (run `bun run build:plugin`)", async () => {
  const dir = await mkdtemp(join(tmpdir(), "plugin-server-"));
  tempDirs.push(dir);
  const fresh = join(dir, "mcp-server.js");

  await buildPluginServer(fresh);

  expect(await Bun.file(PLUGIN_SERVER).text()).toBe(await Bun.file(fresh).text());
});

test("each plugin manifest runs the committed server with node, and its marketplace finds it", async () => {
  for (const path of MANIFESTS) {
    const manifest: PluginManifest = await Bun.file(join(PLUGIN, path)).json();
    const servers = Object.values(manifest.mcpServers);

    expect(manifest.name).toBe("ten-factor");
    expect(servers).toEqual([
      { command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/server/mcp-server.js"] },
    ]);
    expect(await Bun.file(join(PLUGIN, "server/mcp-server.js")).exists()).toBe(true);
  }
  for (const path of MARKETPLACES) {
    const marketplace: Marketplace = await Bun.file(join(ROOT, path)).json();
    const [entry] = marketplace.plugins;

    expect(entry?.name).toBe("ten-factor");
    expect(join(ROOT, entry?.source ?? "")).toBe(PLUGIN);
  }
});

test("the plugin's one skill is named after its folder, and the repo's skill link points at it", async () => {
  const skill = await Bun.file(SKILL).text();

  expect(frontmatter(skill, "name")).toBe("governance");
  expect(await Bun.file(join(ROOT, ".claude/skills/governance/SKILL.md")).text()).toBe(skill);
});

test("every tool the skill may call is served by the built server, run with node", async () => {
  const allowed = frontmatter(await Bun.file(SKILL).text(), "allowed-tools").split(/\s+/);
  // In this repo the server is `gemara` (.mcp.json); installed, Claude Code names it after the plugin.
  const prefixes = ["mcp__gemara__", "mcp__plugin_ten-factor_gemara__"];
  const named = allowed.map((tool) => {
    const prefix = prefixes.find((candidate) => tool.startsWith(candidate));
    expect(prefix).toBeDefined();
    return tool.slice(prefix?.length ?? 0);
  });
  const client = new Client({ name: "plugin-test", version: "0.0.0" });
  await client.connect(
    new StdioClientTransport({ command: "node", args: [PLUGIN_SERVER], stderr: "ignore" }),
  );
  try {
    const served = (await client.listTools()).tools.map((tool) => tool.name);

    expect(named.length).toBeGreaterThan(0);
    for (const prefix of prefixes) {
      expect(allowed.filter((tool) => tool.startsWith(prefix))).toHaveLength(served.length);
    }
    for (const name of named) expect(served).toContain(name);
  } finally {
    await client.close();
  }
});

test("the built server checks Gemara with cue, using the schemas inside the plugin", async () => {
  const client = new Client({ name: "plugin-test", version: "0.0.0" });
  await client.connect(
    new StdioClientTransport({ command: "node", args: [PLUGIN_SERVER], stderr: "ignore" }),
  );
  try {
    const catalog = await Bun.file(
      join(import.meta.dir, "examples/gemara/min-ctl-006-control-catalog.json"),
    ).json();
    const result = await client.callTool({
      name: "check_gemara",
      arguments: { documents: [catalog] },
    });

    expect(result.isError).toBeFalsy();
  } finally {
    await client.close();
  }
});

function frontmatter(markdown: string, key: string): string {
  const match = new RegExp(`^${key}: (.*)$`, "m").exec(markdown.split("\n---")[0] ?? "");
  return match?.[1]?.trim() ?? "";
}
