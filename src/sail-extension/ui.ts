// The settings screen Sail imports from `/sail-extension/ui.js`, in the browser only.
// A placeholder until the real React screen lands; it only proves Sail can load and mount it.
import { extensionId, extensionTitle } from "./extension-id.ts";
import { SAIL_CONFIG_UI, type MountTarget, type SailExtensionUI } from "./sail-contract.ts";

const placeholder = "Governance settings are not built yet.";

/** Placeholder screen. Sail never renders it, but its check needs `ConfigScreen` to be a function. */
export function ConfigScreen(): string {
  return placeholder;
}

/** Draws the placeholder into Sail's settings panel; the returned function clears it. */
export function mount(el: MountTarget): () => void {
  el.textContent = placeholder;
  return () => {
    el.textContent = "";
  };
}

/** The settings UI, under the same id as the core so both read the same storage. */
export const governanceExtensionUI: SailExtensionUI = {
  id: extensionId,
  title: extensionTitle,
  type: SAIL_CONFIG_UI,
  ConfigScreen,
  mount,
};

export default governanceExtensionUI;
