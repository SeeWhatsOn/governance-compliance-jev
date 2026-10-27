// The extension core Sail imports from `/sail-extension/index.js`, in Node and in the browser.
// Isomorphic: plain JS and `fetch` only, no React, DOM or Node APIs.
import { extensionId, extensionTitle } from "./extension-id.ts";
import { wrapWithGovernanceCheck } from "./check/governance-check.ts";
import { SAIL_CONFIG_UI, type SailExtension } from "./sail-contract.ts";

// This file is served at `{engine}/sail-extension/index.js`, so the engine's root is one level up.
// Resolved from the module's own URL, so the check always calls the engine it was loaded from.
const engineBaseUrl = new URL("../", import.meta.url).href;

/** The governance extension: checks watched FDC3 messages with the engine before Sail runs them. */
export const governanceExtension: SailExtension = {
  id: extensionId,
  title: extensionTitle,
  wrapServer(instance, ctx) {
    return wrapWithGovernanceCheck(instance, ctx, { engineBaseUrl });
  },
  getUIExtensions() {
    // Resolved from this module's own URL, so the UI always comes from the same engine.
    return [{ type: SAIL_CONFIG_UI, url: new URL("./ui.js", import.meta.url).href }];
  },
};

export default governanceExtension;
