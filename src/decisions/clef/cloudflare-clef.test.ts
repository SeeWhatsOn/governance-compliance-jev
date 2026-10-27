import { expect, test } from "bun:test";
import { createClefClient, type ClefClientOptions } from "./cloudflare-clef.ts";

// Unit seam: the Workers AI Clef client through `ask`, with fetch stubbed. The stub's replies use the
// real Cloudflare envelope, so Clef's wire names are checked here and nowhere else.

type SentRequest = { url: string; init: RequestInit };

function stubFetch(reply: (sent: SentRequest) => Response | Promise<Response>): {
  fetch: typeof fetch;
  sent: SentRequest[];
} {
  const sent: SentRequest[] = [];
  const stub = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const request = { url: String(input), init: init ?? {} };
    sent.push(request);
    return reply(request);
  };
  return { fetch: stub as typeof fetch, sent };
}

function envelope(result: unknown): Response {
  return Response.json({ success: true, errors: [], messages: [], result });
}

function client(fetchImpl: typeof fetch, overrides: Partial<ClefClientOptions> = {}) {
  return createClefClient({
    endpoint: { accountId: "acct-1", apiToken: "token-1" },
    model: "clef-flash",
    timeoutMs: 1000,
    fetch: fetchImpl,
    ...overrides,
  });
}

test("posts the state and score questions to the pinned Workers AI model and returns the scores", async () => {
  const { fetch, sent } = stubFetch(() =>
    envelope({
      model: "clef-flash",
      answers: { trade_instruction: { type: "noul", noul: 0.96 } },
      usage: { input_tokens: 40, output_tokens: 0 },
    }),
  );

  const answer = await client(fetch).ask({
    state: { intent: null, context: { type: "fdc3.chat.message" } },
    questions: [
      {
        id: "trade_instruction",
        text: "Does this message tell someone to buy or sell a security?",
      },
    ],
  });

  expect(answer).toEqual({ ok: true, model: "clef-flash", scores: { trade_instruction: 0.96 } });
  expect(sent).toHaveLength(1);
  expect(sent[0]?.url).toBe(
    "https://api.cloudflare.com/client/v4/accounts/acct-1/ai/run/@cf/cloudflare/clef-flash",
  );
  expect(sent[0]?.init.method).toBe("POST");
  expect(new Headers(sent[0]?.init.headers).get("authorization")).toBe("Bearer token-1");
  expect(JSON.parse(String(sent[0]?.init.body))).toEqual({
    model: "clef-flash",
    state: { intent: null, context: { type: "fdc3.chat.message" } },
    questions: {
      trade_instruction: {
        type: "noul",
        instructions: "Does this message tell someone to buy or sell a security?",
      },
    },
  });
});

test("a score that is missing or not between 0 and 1 is left out", async () => {
  const { fetch } = stubFetch(() =>
    envelope({
      model: "clef-flash",
      answers: {
        good: { type: "noul", noul: 0.4 },
        too_high: { type: "noul", noul: 1.7 },
        wrong_type: { type: "noul", noul: "high" },
      },
    }),
  );

  const answer = await client(fetch).ask({
    state: "Buy 10k VOD now",
    questions: ["good", "too_high", "wrong_type", "missing"].map((id) => ({ id, text: `${id}?` })),
  });

  expect(answer).toEqual({ ok: true, model: "clef-flash", scores: { good: 0.4 } });
});

test("reports the model Clef says it ran, or the pinned model when the reply doesn't say", async () => {
  const named = stubFetch(() =>
    envelope({ model: "clef", answers: { q: { type: "noul", noul: 0.5 } } }),
  );
  const unnamed = stubFetch(() => envelope({ answers: { q: { type: "noul", noul: 0.5 } } }));
  const request = { state: "hello", questions: [{ id: "q", text: "Q?" }] };

  const pinned = client(unnamed.fetch, { model: "clef" });

  expect(pinned.model).toBe("clef");
  expect(await client(named.fetch).ask(request)).toMatchObject({ ok: true, model: "clef" });
  expect(await pinned.ask(request)).toMatchObject({ ok: true, model: "clef" });
  expect(named.sent[0]?.url).toEndWith("/@cf/cloudflare/clef-flash");
  expect(unnamed.sent[0]?.url).toEndWith("/@cf/cloudflare/clef");
});

/** A fetch that never answers, only rejecting when its abort signal fires (as real fetch does). */
function hangingFetch(): typeof fetch {
  const stub = (_input: string | URL | Request, init?: RequestInit): Promise<Response> =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
    });
  return stub as typeof fetch;
}

test("a call slower than the timeout is abandoned and answers timeout, so the decision goes to Review", async () => {
  const started = Date.now();

  const answer = await client(hangingFetch(), { timeoutMs: 20 }).ask({
    state: "Buy 10k VOD now",
    questions: [{ id: "q", text: "Q?" }],
  });

  expect(answer).toEqual({
    ok: false,
    reason: "timeout",
    detail: "Clef gave no answer within 20 ms",
  });
  expect(Date.now() - started).toBeLessThan(1000);
});

test("an error status, a failed envelope, a network error or a garbled body answers unavailable with the reason", async () => {
  const cases: { name: string; reply: () => Response | Promise<Response>; detail: string }[] = [
    {
      name: "401 with Cloudflare errors",
      reply: () =>
        Response.json(
          {
            success: false,
            errors: [{ code: 10000, message: "Authentication error" }],
            result: null,
          },
          { status: 401 },
        ),
      detail: "Clef answered 401: Authentication error",
    },
    {
      name: "503 with no body",
      reply: () => new Response("", { status: 503 }),
      detail: "Clef answered 503",
    },
    {
      name: "200 but success false",
      reply: () =>
        Response.json({
          success: false,
          errors: [{ code: 5006, message: "Invalid model" }],
          result: null,
        }),
      detail: "Clef answered 200: Invalid model",
    },
    {
      name: "network error",
      reply: () => Promise.reject(new TypeError("fetch failed")),
      detail: "fetch failed",
    },
    {
      name: "not JSON",
      reply: () => new Response("<html>oops</html>"),
      detail: "Clef sent a reply that is not JSON",
    },
    {
      name: "no answers",
      reply: () => envelope({ model: "clef-flash" }),
      detail: "Clef sent a reply with no answers",
    },
  ];

  for (const { name, reply, detail } of cases) {
    const answer = await client(stubFetch(reply).fetch).ask({
      state: "Buy 10k VOD now",
      questions: [{ id: "q", text: "Q?" }],
    });

    expect({ name, answer }).toEqual({
      name,
      answer: { ok: false, reason: "unavailable", detail },
    });
  }
});

test("a local Clef (e.g. on Ollama) is called at its URL with no token, and its bare reply is read", async () => {
  const { fetch, sent } = stubFetch(() =>
    Response.json({
      model: "clef-flash",
      answers: { breach: { type: "noul", noul: 0.94 } },
      usage: { input_tokens: 149, output_tokens: 0 },
    }),
  );

  const answer = await client(fetch, {
    endpoint: { url: "http://localhost:11434/v1/systemone" },
  }).ask({
    state: "Trade booked outside approved venue list.",
    questions: [{ id: "breach", text: "Breach?" }],
  });

  expect(answer).toEqual({ ok: true, model: "clef-flash", scores: { breach: 0.94 } });
  expect(sent[0]?.url).toBe("http://localhost:11434/v1/systemone");
  expect(new Headers(sent[0]?.init.headers).has("authorization")).toBe(false);
});

test("a local Clef's error reply answers unavailable with its message", async () => {
  const { fetch } = stubFetch(() =>
    Response.json({ error: "model 'clef-flash' not found" }, { status: 404 }),
  );

  const answer = await client(fetch, {
    endpoint: { url: "http://localhost:11434/v1/systemone" },
  }).ask({
    state: "x",
    questions: [{ id: "q", text: "Q?" }],
  });

  expect(answer).toEqual({
    ok: false,
    reason: "unavailable",
    detail: "Clef answered 404: model 'clef-flash' not found",
  });
});
