import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_REWRITING_PROVIDER,
  availableRewritingProviders,
  simplifyWithProvider,
} from "../extension/rewriting-provider.js";

const payload = {
  readingTarget: { schemeId: "oxford", level: "8" },
  blocks: [
    { id: "first", text: "Original first." },
    { id: "second", text: "Original second." },
  ],
};

test("keyless browser AI is the default rewriting provider", () => {
  assert.equal(DEFAULT_REWRITING_PROVIDER, "browser-ai");
  assert.deepEqual(availableRewritingProviders(), ["gemini", "openai", "browser-ai"]);
});

test("passes the reading target and blocks to a replaceable adapter", async () => {
  let received;
  const result = await simplifyWithProvider({
    provider: "fixture",
    apiKey: "test-only",
    payload,
    adapters: {
      fixture: async (request) => {
        received = request;
        return [
          { id: "second", text: "Simpler second." },
          { id: "first", text: "Simpler first." },
        ];
      },
    },
  });
  assert.deepEqual(received, { apiKey: "test-only", payload });
  assert.deepEqual(result, [
    { id: "first", text: "Simpler first." },
    { id: "second", text: "Simpler second." },
  ]);
});

test("rejects unsupported providers without falling back silently", async () => {
  await assert.rejects(
    simplifyWithProvider({ provider: "missing", payload }),
    /Unsupported Plainly rewriting provider/,
  );
});

test("rejects missing, duplicate and empty rewritten blocks", async () => {
  for (const blocks of [
    [{ id: "first", text: "Only one." }],
    [{ id: "first", text: "One." }, { id: "first", text: "Duplicate." }],
    [{ id: "first", text: "One." }, { id: "second", text: " " }],
    [{ id: "first", text: "One." }, { id: "wrong", text: "Other." }],
  ]) {
    await assert.rejects(
      simplifyWithProvider({
        provider: "fixture",
        payload,
        adapters: { fixture: async () => blocks },
      }),
      /invalid|omitted/,
    );
  }
});

test("propagates provider errors so the existing fail-open path can restore original text", async () => {
  await assert.rejects(
    simplifyWithProvider({
      provider: "fixture",
      payload,
      adapters: { fixture: async () => { throw new Error("service unavailable"); } },
    }),
    /service unavailable/,
  );
});

test("Gemini adapter uses structured output and developer authentication", async () => {
  const { simplifyWithGemini } = await import("../extension/gemini.js");
  const result = await simplifyWithGemini({apiKey:"test-only",payload,fetchImpl:async (url, options) => {
    assert.match(url,/generativelanguage\.googleapis\.com/);
    assert.equal(options.headers["x-goog-api-key"],"test-only");
    assert.equal(JSON.parse(options.body).generationConfig.responseMimeType,"application/json");
    return {ok:true,json:async()=>({candidates:[{finishReason:"STOP",content:{parts:[{text:JSON.stringify({blocks:payload.blocks})}]}}]})};
  }});
  assert.deepEqual(result,payload.blocks);
  await assert.rejects(simplifyWithGemini({payload}),/credentials/);
  await assert.rejects(simplifyWithGemini({apiKey:"test-only",payload,fetchImpl:async()=>({ok:false,status:429})}),/429/);
});
