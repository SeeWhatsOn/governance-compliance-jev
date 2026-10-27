import { expect, test } from "bun:test";
import { clefFromEnv } from "./clef-from-env.ts";

// Unit seam: which Clef the engine runs with, chosen from env. The real client is checked by where it sends.

const credentials = { CLOUDFLARE_ACCOUNT_ID: "acct-1", CLOUDFLARE_API_TOKEN: "token-1" };

function recordingFetch(): { fetch: typeof fetch; urls: string[] } {
  const urls: string[] = [];
  const stub = async (input: string | URL | Request): Promise<Response> => {
    urls.push(String(input));
    return Response.json({ success: true, result: { model: "clef-flash", answers: {} } });
  };
  return { fetch: stub as typeof fetch, urls };
}

test("without Cloudflare credentials, Clef is unconfigured, every call answers unavailable, and setup warns", async () => {
  const { clef, warning } = clefFromEnv({});

  expect(warning).toBe(
    "CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN are not set: every decision will be Review",
  );
  expect(clef.model).toBe("unconfigured");
  expect(await clef.ask({ state: "x", questions: [{ id: "q", text: "Q?" }] })).toMatchObject({
    ok: false,
    reason: "unavailable",
  });
});

test("with credentials, the Workers AI client is pinned to clef-flash unless CLEF_MODEL picks clef", async () => {
  const flash = recordingFetch();
  const full = recordingFetch();

  const { clef: byDefault, warning } = clefFromEnv(credentials, flash.fetch);
  const { clef: chosen } = clefFromEnv({ ...credentials, CLEF_MODEL: " clef " }, full.fetch);
  expect(warning).toBeNull();
  await byDefault.ask({ state: "x", questions: [] });
  await chosen.ask({ state: "x", questions: [] });

  expect(byDefault.model).toBe("clef-flash");
  expect(chosen.model).toBe("clef");
  expect(flash.urls).toEqual([
    "https://api.cloudflare.com/client/v4/accounts/acct-1/ai/run/@cf/cloudflare/clef-flash",
  ]);
  expect(full.urls).toEqual([
    "https://api.cloudflare.com/client/v4/accounts/acct-1/ai/run/@cf/cloudflare/clef",
  ]);
});

test("CLEF_URL points the engine at a local Clef, with no Cloudflare credentials needed", async () => {
  const local = recordingFetch();

  const { clef, warning } = clefFromEnv(
    { CLEF_URL: " http://localhost:11434/v1/systemone " },
    local.fetch,
  );
  await clef.ask({ state: "x", questions: [] });

  expect(warning).toBeNull();
  expect(clef.model).toBe("clef-flash");
  expect(local.urls).toEqual(["http://localhost:11434/v1/systemone"]);
});

test("CLEF_TIMEOUT_MS sets how long a call may take", async () => {
  const hanging = ((_input: string | URL | Request, init?: RequestInit) =>
    new Promise((_resolve, reject) =>
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)),
    )) as typeof fetch;

  const answer = await clefFromEnv({ ...credentials, CLEF_TIMEOUT_MS: "20" }, hanging).clef.ask({
    state: "x",
    questions: [],
  });

  expect(answer).toEqual({
    ok: false,
    reason: "timeout",
    detail: "Clef gave no answer within 20 ms",
  });
});

test("throws on a half-set credential pair, an unknown model or a bad timeout, so a misconfigured engine won't start", () => {
  expect(() => clefFromEnv({ CLOUDFLARE_ACCOUNT_ID: "acct-1" })).toThrow("CLOUDFLARE_API_TOKEN");
  expect(() => clefFromEnv({ CLOUDFLARE_API_TOKEN: "token-1" })).toThrow("CLOUDFLARE_ACCOUNT_ID");
  expect(() => clefFromEnv({ ...credentials, CLEF_MODEL: "clef-2026-09" })).toThrow("CLEF_MODEL");
  for (const timeout of ["0", "-5", "fast", "1.5"]) {
    expect(() => clefFromEnv({ ...credentials, CLEF_TIMEOUT_MS: timeout })).toThrow(
      "CLEF_TIMEOUT_MS",
    );
  }
});
