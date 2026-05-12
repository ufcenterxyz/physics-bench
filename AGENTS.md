# AGENTS.md
This file provides guidance to Verdent when working with code in this repository.

## Table of Contents
1. Commonly Used Commands
2. High-Level Architecture & Structure
3. Key Rules & Constraints
4. Development Hints

## Commands
- `pnpm install` — install deps (pnpm is the only supported package manager; see `packageManager` field in `package.json`).
- `pnpm dev` — Next.js dev server with Turbopack on `http://localhost:3000`. Requires Node 22+.
- `pnpm build` / `pnpm start` — production build + serve.
- `pnpm lint` — runs `eslint --fix` (note: no `tsc --noEmit` script; type-check happens via `next build` or the editor).
- `node scripts/test-api.ts` — Phase 2 mock tests for `extract-code`, `cache`, and the `/api/generate-simulator` happy/force/cache paths (fetch is stubbed inside the script). [inferred from file header]
- `pytest tests/e2e/test_happy_paths.py -v -s --browser=chromium` — Playwright E2E suite. The dev server must already be running at `localhost:3000`; screenshots land in `e2e-screenshots/`.
- Run a single E2E test: `pytest tests/e2e/test_happy_paths.py::test_hp1_reference_panel -v -s --browser=chromium`.

## Architecture
- **Single-page Next.js 16 app (App Router, Node runtime).** UI lives in `app/page.tsx`; all stateful orchestration is centralised in `lib/useBenchmarkOrchestrator.ts` (selected models, API key, params, cache reload ticks). Components in `components/` are presentational and take props from that hook.
- **Three API routes**, all `runtime = "nodejs"` + `dynamic = "force-dynamic"`:
  - `app/api/generate-simulator/route.ts` — **SSE** endpoint. Wraps `streamGenerateSimulator` (async generator in `lib/route-handlers/generate-simulator.ts`). Always returns HTTP 200; the real outcome rides in the final `done` event. Intermediate events: `transcript-init`, `attempt-start`, `assistant-message`, `correction`.
  - `app/api/cache/route.ts` — `GET` inventory + `DELETE ?slug=` for the on-disk cache.
  - `app/api/models/route.ts` — thin proxy to OpenRouter `/v1/models`; works without a key.
- **Generation pipeline (`lib/route-handlers/generate-simulator.ts`):** up to `MAX_ATTEMPTS = 5` round-trips against OpenRouter. Truncation → `correctionForTruncation`; parse failure → `correctionForExtraction`. Continuation mode (caller-supplied `messages`) **always bypasses the cache** and is used for runtime-error self-correction.
- **Disk cache (`lib/cache.ts`):** `generated-simulators/<slug>.js` (with a mandatory `// model: <id>` first-line header) + sidecar `<slug>.trace.json` (full transcript + usage). Slugs are `[a-z0-9-]+` only; `deleteCacheBySlug` enforces that regex to prevent traversal. `cache-shared.ts` holds the client-safe `slugify` + `CacheEntry` types — never import `cache.ts` from client code.
- **Simulator runtime (`public/workers/simulator-host.js`):** OffscreenCanvas Web Worker. Receives a code string, evaluates it via `new Function(...)`, then drives `step / getInfo / reset` from a `setTimeout` loop. The worker — not the model — draws every panel from `getInfo().theta1/theta2` using a fixed pivot + scale derived from `L1+L2`. **Models never draw.**
- **Client glue:** `lib/useSimulatorWorker.ts` (one worker per panel; `transferControlToOffscreen` is one-shot, so the worker is created once and reused via `setCode`), `lib/useModelGeneration.ts` (SSE client → `GenerateProgress` snapshots).
- **External deps:** OpenRouter `chat/completions` (only outbound network call), HeroUI v3, react-markdown + remark-gfm, next-themes. The only env var read is `OPENROUTER_SITE_URL` (used as the `HTTP-Referer` header to OpenRouter; defaults to `http://localhost:3000`).

```mermaid
flowchart LR
  UI[app/page.tsx + components/] -->|hook| Orch[useBenchmarkOrchestrator]
  Orch -->|fetch SSE| API1[/api/generate-simulator/]
  Orch -->|fetch| API2[/api/models/]
  Orch -->|fetch| API3[/api/cache/]
  API1 --> RH[streamGenerateSimulator]
  RH -->|chat/completions| OR[(OpenRouter)]
  RH -->|read/write| Disk[(generated-simulators/<br/>*.js + *.trace.json)]
  API3 --> Disk
  Orch -->|code string| W[useSimulatorWorker]
  W -->|postMessage| Worker[public/workers/<br/>simulator-host.js]
  Worker -->|OffscreenCanvas draw| Panel[SimulatorPanel canvas]
```

## Key Rules & Constraints
- **No `CLAUDE.md`, no `.cursor/rules`, no `.github/copilot-instructions.md`** in this repo — the README is the only narrative source. [inferred]
- **API key handling:** stored in `localStorage` under `dp-benchmark.openrouter-key`, forwarded as `Authorization: Bearer …` on every generation request. Never written to disk server-side — do not add server-side persistence.
- **Simulator contract is part of the prompt** (`lib/prompt.ts`). Output must be exactly one fenced block; first non-fence line must literally start with `function createSimulator(`. The worker uses `new Function("return (" + code + ")")`, so no `import`, no `export`, no module wrappers, no top-level `await`, no DOM/network APIs, no timers, and no `draw` method.
- **`SIMULATOR_MAX_TOKENS = 16000`** is hardcoded in `lib/openrouter.ts`; the truncation-correction message quotes that number, so update both together if you change it.
- **Cache file header `// model: <id>\n` is required.** `listCache` parses it to recover the original (case-preserving, slash-bearing) model id. Files lacking the header still load (legacy fallback) but show up with `modelId: null` in the inventory.
- **Continuation mode (`messages` field on the POST body) always skips the cache** and never reads it — used for runtime-error self-correction. The transcript must end with a `user` turn.
- **Generated simulators are intentionally NOT gitignored** so a fresh clone reuses cached outputs (see `.gitignore` lines 42–47). `.gstack/`, `.icon-generator/`, and `.pytest_cache/` are.
- **TypeScript path alias:** `@/*` → repo root (see `tsconfig.json`). Use it instead of long relative paths.
- **ESLint specifics:** `react-hooks/exhaustive-deps` is **disabled** (don't fight it); `no-console` is `warn`; `import/order` enforces grouped imports with blank lines between groups; `react/jsx-sort-props` enforces sorted JSX props (callbacks last, shorthand first, reserved first). `tests/*` and `scripts/*` are globally ignored by ESLint.
- **Workers must stay in `public/workers/`.** `transferControlToOffscreen()` is one-shot per `<canvas>`, so `useSimulatorWorker` creates the worker once and hot-swaps code via `setCode` — don't add code paths that re-create the worker on prop changes.

## Development Hints
- **Adding a new physics problem** (per the README's roadmap pattern): edit `lib/prompt.ts` with a new system+user prompt and interface contract, then update `drawDoublePendulum` in `public/workers/simulator-host.js` (or add a sibling renderer) so the host owns visualization. The double-pendulum wiring is the reference for every layer.
- **Adding a new API route:** create `app/api/<name>/route.ts`, set `runtime = "nodejs"` and `dynamic = "force-dynamic"`, and put Node-only logic in `lib/route-handlers/<name>.ts` so the route file stays a thin adapter (mirrors `generate-simulator` / `models`).
- **Adding a new SSE event type:** extend the `GenerateEvent` union in `lib/route-handlers/generate-simulator.ts`, then handle it in `lib/useModelGeneration.ts` (the SSE consumer). The route file forwards every event verbatim via `sseLine(ev.type, ev)`, so it usually needs no change.
- **Adding a new cached metadata field:** put it in `CachedTrace` (`lib/cache.ts`) and write it from the success branch of `streamGenerateSimulator`; reads must tolerate older entries that lack the field (see `readCacheTrace`'s shape check).
- **CI/CD:** there is no `.github/workflows/` directory in this repo, so there is no pipeline to extend. [inferred] If you add one, mirror the local commands above (`pnpm lint`, `pnpm build`, optional Playwright run against `pnpm start`).
- **When debugging a model that fails:** open the conversation inspector on the panel — every cache hit and live generation carries the full transcript (system → user → assistant → corrections). The "Re-fix with error" button feeds a worker runtime error back as a `user` correction via `runtimeCorrect` in the orchestrator.
