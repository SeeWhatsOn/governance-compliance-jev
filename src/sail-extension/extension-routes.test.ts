import { afterEach, expect, test } from "bun:test";
import { startTestEngine, type TestEngine } from "../engine/start-test-engine.ts";

let engine: TestEngine | undefined;

afterEach(async () => {
  await engine?.stop();
  engine = undefined;
});

test.each(["index.js", "ui.js"])(
  "GET /sail-extension/%s is public JavaScript any origin can import",
  async (file) => {
    engine = await startTestEngine();

    const res = await fetch(`${engine.baseUrl}/sail-extension/${file}`, {
      headers: { origin: "http://sail.example" },
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toStartWith("text/javascript");
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect((await res.text()).length).toBeGreaterThan(0);
  },
);
