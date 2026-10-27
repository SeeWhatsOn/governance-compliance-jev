import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { startTestEngine, type TestEngine } from "../engine/start-test-engine.ts";
import {
  isSailExtension,
  pickSailExtension,
  pickSailExtensionUIs,
  SAIL_CONFIG_UI,
} from "./sail-contract.ts";

// Checks the bundles the engine serves against the host's own duck-type checks, to catch
// drift from Sail's contract. Bun can't import over http, so the served files are saved
// side by side and imported from disk, which keeps their relative URLs working.
let engine: TestEngine;
let dir: string;

beforeAll(async () => {
  engine = await startTestEngine();
  // realpath: macOS temp dirs sit behind a symlink, and import.meta.url reports the real path.
  dir = await realpath(await mkdtemp(join(tmpdir(), "sail-extension-")));
  for (const file of ["index.js", "ui.js"]) {
    const res = await fetch(`${engine.baseUrl}/sail-extension/${file}`);
    await Bun.write(join(dir, file), await res.text());
  }
});

afterAll(async () => {
  await engine.stop();
  await rm(dir, { recursive: true, force: true });
});

test("the served core passes Sail's extension check", async () => {
  const core = pickSailExtension(await import(join(dir, "index.js")));

  expect(isSailExtension(core)).toBe(true);
});

test("the served core wraps Sail's instance with the check", async () => {
  const core = pickSailExtension(await import(join(dir, "index.js")));

  expect(typeof core?.wrapServer).toBe("function");
});

test("the core points Sail at the settings UI next to itself", async () => {
  const core = pickSailExtension(await import(join(dir, "index.js")));

  expect(core?.getUIExtensions()).toEqual([
    { type: SAIL_CONFIG_UI, url: pathToFileURL(join(dir, "ui.js")).href },
  ]);
});

test("the served UI passes Sail's UI check, shares the core's id, and can be mounted", async () => {
  const core = pickSailExtension(await import(join(dir, "index.js")));
  const uis = pickSailExtensionUIs(await import(join(dir, "ui.js")));
  const el = { textContent: null as string | null };

  expect(uis.map((ui) => ({ id: ui.id, type: ui.type }))).toEqual([
    { id: core!.id, type: SAIL_CONFIG_UI },
  ]);
  // Hosts draw only through `mount`, so a UI without it would leave the panel empty.
  const unmount = uis[0]!.mount!(el, { storage: unusedStorage });
  expect(el.textContent).not.toBe("");
  unmount();
  expect(el.textContent).toBe("");
});

const unusedStorage = {
  get: () => Promise.resolve(null),
  set: () => Promise.resolve(),
  remove: () => Promise.resolve(),
};
