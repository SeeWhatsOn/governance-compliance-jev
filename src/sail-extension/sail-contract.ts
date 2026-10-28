// The Sail extension contract, copied from `@finos/sail-extension` (finos/FDC3-Sail PR 396,
// branch `pluggable-sail`, commit c2ed8581) because that package isn't on npm.
// Kept as close to the original as possible so a re-diff shows drift; the only changes are
// local structural types in place of its `@finos/sail-headless-agent` and `react` imports, and
// `MountElement` in place of `HTMLElement`, so the isomorphic core type-checks without DOM types.
// `sail-contract.test.ts` checks our built modules still pass its duck-type checks.

/** The parts of Sail's `FDC3ServerInstance` an extension uses; the real object has more. */
export interface FDC3ServerInstance {
  receive(message: ReceivableMessage, from: InstanceID): Promise<void>;
  post(message: object, to: InstanceID): Promise<void>;
  createUUID(): string;
  log(message: string): void;
  getInstanceDetails(id: InstanceID): { appId: string; instanceId: InstanceID } | undefined;
  getCurrentChannel(id: InstanceID): { id: string } | null;
  getContextListeners(): ContextListenerRegistration[];
  updateChannelContext(
    channelId: string,
    context: { type: string },
    metadata: { source: { appId: string; instanceId: InstanceID } },
  ): void;
}

/** One app's context listener. `channelId` null means it follows the app's user channel. */
export type ContextListenerRegistration = {
  appId: string;
  instanceId: InstanceID;
  channelId: string | null;
  /** null = all types, a string = one type, an array = several (FDC3 3.0). */
  contextType: string | string[] | null;
};

/** Sail's per-app-instance ID: an unguessable UUID, not an app ID. */
export type InstanceID = string;

/** Any inbound DACP message from an app; narrow by `type`. */
export type ReceivableMessage = { type: string };

/**
 * Host-owned persistence for one extension.
 *
 * Extensions must not keep their own durable state. Anything that must survive
 * a browser restart, a session replace, or a remount of the config screen is
 * read and written here. The host decides the backing store.
 */
export interface SailExtensionStorage {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T): Promise<void>;
  remove(key: string): Promise<void>;
}

/** What the host passes to `wrapServer`. */
export interface SailExtensionContext {
  storage: SailExtensionStorage;
}

/** Settings-panel contribution. Hosts filter loaded UI modules with this type. */
export const SAIL_CONFIG_UI = "sail.config";

/** One browser UI module: a type slot and the URL to import. */
export type SailExtensionUIRef = {
  type: string;
  url: string;
};

/**
 * Isomorphic extension module (no React, no Node APIs).
 *
 * `wrapServer` must not close over user settings — re-read `ctx.storage` on
 * each intercepted call.
 */
export interface SailExtension {
  id: string;
  title: string;
  wrapServer?: (instance: FDC3ServerInstance, ctx: SailExtensionContext) => FDC3ServerInstance;
  getUIExtensions(): SailExtensionUIRef[];
}

/** Props the host gives the settings screen. */
export type SailExtensionConfigProps = {
  storage: SailExtensionStorage;
};

/** The element the host draws a UI into: an `HTMLElement` in the original; only UI code needs more. */
export type MountElement = object;

/** One browser UI module. Hosts only ever call `mount`; `ConfigScreen` must still be a function. */
export type SailExtensionUI = {
  id: string;
  title: string;
  type: string;
  // A React `ComponentType` in the original; any function passes the host's check.
  ConfigScreen: (props: SailExtensionConfigProps) => unknown;
  mount?(el: MountElement, props: SailExtensionConfigProps): () => void;
};

/**
 * Wrap an `FDC3ServerInstance` with method overrides.
 *
 * Uses a Proxy so host-specific methods (Sail session APIs, `SailDesktopAgent`
 * controllers) still resolve on the inner instance. Methods are bound to the
 * proxy so `this.receive` inside `start` / `handleMessage` hits overrides.
 */
export function applyExtensions<T extends FDC3ServerInstance>(
  inner: T,
  overrides: Partial<FDC3ServerInstance>,
): T {
  return new Proxy(inner, {
    get(target, prop, receiver) {
      if (Object.prototype.hasOwnProperty.call(overrides, prop)) {
        const value = overrides[prop as keyof FDC3ServerInstance];
        if (typeof value === "function") {
          return value.bind(receiver);
        }
        return value;
      }
      const value: unknown = Reflect.get(target, prop, receiver);
      if (typeof value === "function") {
        // Bind to the proxy so `wrapped.start()` / `handleMessage` still see
        // overridden methods like `receive` via `this`.
        return (value as (this: unknown, ...args: never[]) => unknown).bind(receiver);
      }
      return value;
    },
  });
}

/** The host's check for a core module. */
export function isSailExtension(value: unknown): value is SailExtension {
  if (value === null || typeof value !== "object") {
    return false;
  }
  const candidate = value as SailExtension;
  return (
    typeof candidate.id === "string" &&
    typeof candidate.title === "string" &&
    typeof candidate.getUIExtensions === "function"
  );
}

/** How the host finds the core in an imported module: the module, its default, or a named export. */
export function pickSailExtension(mod: unknown): SailExtension | undefined {
  if (isSailExtension(mod)) {
    return mod;
  }
  if (mod === null || typeof mod !== "object") {
    return undefined;
  }
  const record = mod as Record<string, unknown>;
  if (isSailExtension(record.default)) {
    return record.default;
  }
  return Object.values(record).find((value) => isSailExtension(value)) as SailExtension | undefined;
}

/** The host's check for a UI module. */
export function isSailExtensionUI(value: unknown): value is SailExtensionUI {
  if (value === null || typeof value !== "object") {
    return false;
  }
  const candidate = value as SailExtensionUI;
  return (
    typeof candidate.id === "string" &&
    typeof candidate.title === "string" &&
    typeof candidate.type === "string" &&
    typeof candidate.ConfigScreen === "function"
  );
}

/** How the host finds UIs in an imported module: the module, an array, its default, or named exports. */
export function pickSailExtensionUIs(mod: unknown): SailExtensionUI[] {
  if (isSailExtensionUI(mod)) {
    return [mod];
  }
  if (Array.isArray(mod)) {
    return mod.filter(isSailExtensionUI);
  }
  if (mod === null || typeof mod !== "object") {
    return [];
  }
  const found: SailExtensionUI[] = [];
  const seen = new Set<SailExtensionUI>();
  const record = mod as Record<string, unknown>;
  for (const value of [record.default, ...Object.values(record)]) {
    const items: unknown[] = Array.isArray(value) ? value : [value];
    for (const item of items) {
      if (isSailExtensionUI(item) && !seen.has(item)) {
        seen.add(item);
        found.push(item);
      }
    }
  }
  return found;
}
