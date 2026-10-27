// The settings screen Sail imports from `/sail-extension/ui.js`, in the browser only.
// React is bundled in, and the screen draws into its own root, so it never meets Sail's React.
import { createRoot } from "react-dom/client";
import { ConfigScreen } from "./settings/ConfigScreen.tsx";
import { extensionId, extensionTitle } from "./extension-id.ts";
import {
  SAIL_CONFIG_UI,
  type SailExtensionConfigProps,
  type SailExtensionUI,
} from "./sail-contract.ts";

export { ConfigScreen };

/** Draws the settings screen into Sail's panel; the returned function takes it down again. */
export function mount(el: HTMLElement, props: SailExtensionConfigProps): () => void {
  const root = createRoot(el);
  root.render(<ConfigScreen storage={props.storage} />);
  return () => root.unmount();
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
