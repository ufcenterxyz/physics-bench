#!/usr/bin/env node
/**
 * Phase 2 mock tests. Run with:  node scripts/test-api.ts
 *
 * Covers:
 *   1) extractSimulatorCode happy paths + failure
 *   2) cache slug + read/write/delete round-trip
 *   3) /api/generate-simulator POST flow with fetch stubbed:
 *        - first call → cached:false, file is written
 *        - second call → cached:true, fetch not invoked
 *        - force=true → cached:false, fetch invoked again
 */

import { promises as fs } from "node:fs";
import path from "node:path";

let failed = 0;
let passed = 0;

function ok(name: string, cond: boolean, extra?: string) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.error(`  ✗ ${name}${extra ? " — " + extra : ""}`);
  }
}

async function main() {
  // --- 1) extractSimulatorCode ---
  console.log("[1] extractSimulatorCode");
  const { extractSimulatorCode, CodeExtractionError } = await import(
    "../lib/extract-code.ts"
  );

  ok(
    "```js fenced block",
    extractSimulatorCode(
      "preamble\n```js\nfunction createSimulator(p){ return {}; }\n```\ntail",
    ).startsWith("function createSimulator("),
  );

  ok(
    "```javascript fenced block",
    extractSimulatorCode(
      "```javascript\nfunction createSimulator(p){ return {}; }\n```",
    ).includes("createSimulator"),
  );

  ok(
    "no-fence fallback when starts with function createSimulator",
    extractSimulatorCode("function createSimulator(p){ return {}; }").includes(
      "createSimulator",
    ),
  );

  ok(
    "picks first fence when multiple",
    extractSimulatorCode(
      "```js\nfunction createSimulator(){}\n```\n```js\nfunction other(){}\n```",
    ).includes("createSimulator"),
  );

  let threw = false;
  try {
    extractSimulatorCode("I am a chatty model and never gave code.");
  } catch (e) {
    threw = e instanceof CodeExtractionError;
  }
  ok("throws when no createSimulator anywhere", threw);

  let threw2 = false;
  try {
    extractSimulatorCode("```js\nvar nope = 1;\n```");
  } catch (e) {
    threw2 = e instanceof CodeExtractionError;
  }
  ok("throws when fence missing createSimulator", threw2);

  // --- 2) cache slug + round-trip ---
  console.log("[2] cache.ts");
  const cacheMod = await import("../lib/cache.ts");
  const { slugify, readCache, writeCache, deleteCache } = cacheMod;

  ok(
    "slugify lowercases and replaces /",
    slugify("Anthropic/Claude-Opus-4") === "anthropic--claude-opus-4",
  );
  ok(
    "slugify collapses runs of non-allowed chars",
    slugify("openai/gpt-4.1@2024") === "openai--gpt-4--1--2024",
  );

  const TEST_MODEL = "__phase2_test__/mock-model";
  const TEST_PATH = path.join(
    process.cwd(),
    "generated-simulators",
    slugify(TEST_MODEL) + ".js",
  );
  // Ensure clean state before.
  await deleteCache(TEST_MODEL);

  ok("readCache returns null when missing", (await readCache(TEST_MODEL)) === null);
  await writeCache(TEST_MODEL, "function createSimulator(){return{};}\n");
  const rt = await readCache(TEST_MODEL);
  ok(
    "readCache round-trips writeCache",
    rt === "function createSimulator(){return{};}\n",
  );
  ok("deleteCache returns true when present", (await deleteCache(TEST_MODEL)) === true);
  ok("deleteCache returns false when absent", (await deleteCache(TEST_MODEL)) === false);
  // Confirm file gone.
  let exists = true;
  try {
    await fs.access(TEST_PATH);
  } catch {
    exists = false;
  }
  ok("cache file removed from disk", !exists);

  // --- 3) /api/generate-simulator flow with fetch stubbed ---
  console.log("[3] runGenerateSimulator flow (fetch stubbed)");

  let fetchCallCount = 0;
  const FAKE_CODE =
    "function createSimulator(p){ return { step(){}, draw(){}, getInfo(){return{};}, reset(){} }; }";
  const FAKE_COMPLETION = "Here is the code:\n```js\n" + FAKE_CODE + "\n```";
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    fetchCallCount++;
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: FAKE_COMPLETION } }],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as any;

  const { runGenerateSimulator } = await import(
    "../lib/route-handlers/generate-simulator.ts"
  );

  // Clean cache for the test model.
  await deleteCache(TEST_MODEL);

  // First call — should hit OpenRouter (stub), write cache, return cached:false.
  let r = await runGenerateSimulator({
    key: "sk-or-fake",
    model: TEST_MODEL,
    force: false,
  });
  ok("first call: status 200", r.status === 200);
  ok("first call: cached=false", (r.body as any).cached === false);
  ok(
    "first call: code present",
    typeof (r.body as any).code === "string" &&
      (r.body as any).code.includes("createSimulator"),
  );
  ok(
    "first call: raw_response_chars numeric",
    typeof (r.body as any).raw_response_chars === "number",
  );
  ok("first call: fetch was invoked once", fetchCallCount === 1);
  ok("first call: cache file written", (await readCache(TEST_MODEL)) !== null);

  // Second call — should be served from cache, no new fetch.
  r = await runGenerateSimulator({
    key: "sk-or-fake",
    model: TEST_MODEL,
    force: false,
  });
  ok("second call: status 200", r.status === 200);
  ok("second call: cached=true", (r.body as any).cached === true);
  ok("second call: fetch NOT invoked again", fetchCallCount === 1);
  ok(
    "second call: code contains createSimulator",
    typeof (r.body as any).code === "string" &&
      (r.body as any).code.includes("createSimulator"),
  );

  // Force regenerate — should bypass cache and call fetch.
  r = await runGenerateSimulator({
    key: "sk-or-fake",
    model: TEST_MODEL,
    force: true,
  });
  ok("force call: status 200", r.status === 200);
  ok("force call: cached=false", (r.body as any).cached === false);
  ok("force call: fetch invoked again", fetchCallCount === 2);

  // Missing model.
  r = await runGenerateSimulator({
    key: "sk-or-fake",
    model: null,
    force: false,
  });
  ok(
    "missing_model: status 400",
    r.status === 400 && (r.body as any).error === "missing_model",
  );

  // Missing key.
  r = await runGenerateSimulator({
    key: null,
    model: TEST_MODEL,
    force: false,
  });
  ok(
    "missing_key: status 400",
    r.status === 400 && (r.body as any).error === "missing_key",
  );

  // Extraction failure path: stub returns garbage.
  await deleteCache(TEST_MODEL);
  globalThis.fetch = (async () => {
    fetchCallCount++;
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: "I refuse to write code today." } }],
      }),
      { status: 200 },
    );
  }) as any;
  r = await runGenerateSimulator({
    key: "sk-or-fake",
    model: TEST_MODEL,
    force: false,
  });
  ok(
    "extraction_failed: status 422",
    r.status === 422 && (r.body as any).error === "extraction_failed",
  );
  ok(
    "extraction_failed: preview present",
    typeof (r.body as any).model_response_preview === "string",
  );

  // 401 path: stub returns 401.
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ error: "bad key" }), { status: 401 })) as any;
  r = await runGenerateSimulator({
    key: "sk-or-bad",
    model: TEST_MODEL,
    force: true,
  });
  ok(
    "openrouter 401 → invalid_key 401",
    r.status === 401 && (r.body as any).error === "invalid_key",
  );

  // Cleanup.
  await deleteCache(TEST_MODEL);
  globalThis.fetch = originalFetch;

  // --- 4) runListModels — no-key path returns public catalog ---
  console.log("[4] runListModels");
  const { runListModels } = await import("../lib/route-handlers/models.ts");

  let modelsFetchCount = 0;
  let lastAuthHeader: string | undefined;
  globalThis.fetch = (async (_url: any, init?: any) => {
    modelsFetchCount++;
    const headers = (init?.headers ?? {}) as Record<string, string>;
    lastAuthHeader = headers["Authorization"] ?? headers["authorization"];
    return new Response(
      JSON.stringify({ data: [{ id: "anthropic/claude-opus-4", name: "Claude Opus 4" }] }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as any;

  let lr = await runListModels(null);
  ok(
    "no key: status 200 (was 400 in phase 2)",
    lr.status === 200,
    `got ${lr.status}`,
  );
  ok("no key: body is upstream catalog", Array.isArray((lr.body as any)?.data));
  ok("no key: no Authorization header sent upstream", lastAuthHeader === undefined);

  lr = await runListModels("sk-or-fake");
  ok("with key: status 200", lr.status === 200);
  ok(
    "with key: Authorization header forwarded",
    lastAuthHeader === "Bearer sk-or-fake",
  );

  // 401 path still maps to invalid_key.
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ error: "bad key" }), { status: 401 })) as any;
  lr = await runListModels("sk-or-bad");
  ok(
    "upstream 401 → invalid_key 401",
    lr.status === 401 && (lr.body as any).error === "invalid_key",
  );

  void modelsFetchCount;
  globalThis.fetch = originalFetch;

  console.log(`\nResults: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error("Test runner crashed:", e);
  process.exit(2);
});
