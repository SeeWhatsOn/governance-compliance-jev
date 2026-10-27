import { join } from "node:path";

/** The files Sail imports, by the name they're served under. */
type Bundles = Record<string, string>;

const entrypoints = [join(import.meta.dir, "index.ts"), join(import.meta.dir, "ui.tsx")];

// Public, because `import()` can't send an API key, and the files hold code, not rules.
// Any origin may load them; browsers refuse cross-origin modules without CORS and a JS type.
const headers = {
  "content-type": "text/javascript; charset=utf-8",
  "access-control-allow-origin": "*",
};

/**
 * Bundles core and UI into one self-contained ESM file each. Sail's Node loader
 * can't resolve package imports from a remote file, and browsers have no import map,
 * so nothing may stay external and no file may import a shared chunk.
 */
async function buildBundles(): Promise<Bundles> {
  const result = await Bun.build({
    entrypoints,
    target: "browser",
    format: "esm",
    naming: "[name].[ext]",
    // React picks its build from NODE_ENV, and Bun defaults it to development: about 4x larger.
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
  });
  const bundles: Bundles = {};
  for (const output of result.outputs) {
    bundles[output.path.replace(/^.*\//, "")] = await output.text();
  }
  return bundles;
}

/** `GET /sail-extension/index.js` and `/ui.js`, bundled once when the server starts. */
export function sailExtensionRoutes(): Record<string, { GET: () => Promise<Response> }> {
  const bundles = buildBundles();
  // Don't let a failed build crash the engine; the routes answer 500 instead.
  bundles.catch((error: unknown) => console.error("Sail extension build failed:", error));
  const routes: Record<string, { GET: () => Promise<Response> }> = {};
  for (const file of ["index.js", "ui.js"]) {
    routes[`/sail-extension/${file}`] = {
      async GET() {
        const code = (await bundles.catch(() => undefined))?.[file];
        if (code === undefined) {
          return Response.json({ error: "Sail extension unavailable" }, { status: 500 });
        }
        return new Response(code, { headers });
      },
    };
  }
  return routes;
}
