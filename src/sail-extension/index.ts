// The extension core Sail imports from `/sail-extension/index.js`, in Node and in the browser.
// Isomorphic: plain JS and `fetch` only, no React, DOM or Node APIs.
import { extensionId, extensionTitle } from "./extension-id.ts";
import { SAIL_CONFIG_UI, type SailExtension } from "./sail-contract.ts";

/** The governance extension. No `wrapServer` yet, so Sail runs unchanged until the check lands. */
export const governanceExtension: SailExtension = {
  id: extensionId,
  title: extensionTitle,
  getUIExtensions() {
    // Resolved from this module's own URL, so the UI always comes from the same engine.
    return [{ type: SAIL_CONFIG_UI, url: new URL("./ui.js", import.meta.url).href }];
  },
};

export default governanceExtension;
