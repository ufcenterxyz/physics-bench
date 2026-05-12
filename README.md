<p align="center">
  <img src="public/icon.png" alt="Physics Bench" width="120" />
</p>

<h1 align="center">Physics Bench</h1>

<p align="center">
  Side-by-side benchmark for LLM-generated physics-simulator implementations.
</p>

<p align="center">
  <a href="https://verdent.ai"><img alt="Built with Verdent" src="https://img.shields.io/badge/Built%20with-Verdent-7c3aed?style=for-the-badge" /></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-22c55e?style=for-the-badge" /></a>
  <a href="https://github.com/ufcenterxyz/physics-bench/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/ufcenterxyz/physics-bench/ci.yml?branch=main&style=for-the-badge&label=CI" /></a>
  <img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-000000?style=for-the-badge&logo=next.js" />
  <img alt="React 19" src="https://img.shields.io/badge/React-19-61dafb?style=for-the-badge&logo=react&logoColor=000" />
</p>

<p align="center">
  <img src="public/og-image.png" alt="Pit LLM-generated simulators against each other" width="720" />
</p>

> **Built with [Verdent](https://verdent.ai)** — an agentic coding assistant.

---

## What this is

Pick any set of models on OpenRouter, ask each one to write a JavaScript
simulator for a chosen physics problem, and watch them run against the same
parameters, the same integration step, and the same fixed-layout rendering.
Every model gets the same prompt; every panel renders through the same host
drawer. The only thing that can differ is the simulation itself — so
chaotic divergence, numerical instability, energy drift, and missed corner
cases show up visually within seconds.

Currently shipping with the **double pendulum** as the first benchmark
problem. The pipeline (prompt → SSE generation → on-disk cache → Web
Worker → host-side render) is general — new physics problems plug in by
swapping the prompt and the host renderer.

## Why

Most "LLM coding" benchmarks score a static deliverable: did the model
produce code that passes hidden tests? That tells you whether one model is
better than another on average, but it does not tell you what *kind* of
mistakes each one makes.

Physics simulation is a useful microscope because:

- The same problem has a deterministic ground truth, but reaching it
  requires several non-trivial decisions (equations of motion, integration
  scheme, constraint forces, sign conventions, numerical stability).
- Bugs show up *visually* and *over time* — you don't need a test suite to
  see that a pendulum is swinging through the ceiling, drifting in energy,
  or pinned to one convention while another model uses a different one.
- Running multiple simulators side-by-side under identical conditions
  surfaces convention disagreements that a unit test would not catch
  (e.g., θ measured from up-vertical vs. down-vertical).

## Features

- **Live model picker** backed by the OpenRouter catalog (≈365 models at
  time of writing); free to browse without a key, requires a key to
  generate.
- **Streaming generation** via Server-Sent Events. Each panel shows
  `Attempt N/5` in real time with token counts; if the model truncates or
  emits unparseable output, the server appends a corrective user message
  and tries again.
- **Conversation inspector** on every panel — view the full
  `system → user → assistant → correction → assistant → …` transcript,
  rendered as Markdown with `pre` code blocks.
- **Disk cache with sidecar transcripts.** `<slug>.js` holds the code with
  a `// model: <id>` header so the inventory endpoint can recover the
  original model id; `<slug>.trace.json` holds the full conversation so
  cache hits still open the inspector with content.
- **Cache management UI** — a modal lists every cached model with Add /
  Delete / Clear-all, sorted by mtime, with relative timestamps.
- **Runtime-error correction.** When a worker throws (NaN propagation,
  divide-by-zero, broken `reset`, …), a "Re-fix with error" button feeds
  the error message back into the conversation as a `user` correction so
  the model can patch its own code without losing prior context.
- **Host-controlled rendering.** Models implement `step / getInfo / reset`
  only — no `draw`. The host renders every panel from
  `info.theta1 / theta2`, using a fixed pivot, fixed scale, and identical
  styling. Visual differences == real physics differences.
- **Hot code-swap.** When new code arrives (Re-run, runtime correction,
  cache invalidate), the worker is told to `setCode` and re-instantiates
  the simulator in-place — no canvas re-transfer.
- **Custom confirm dialog** stacked correctly above other modals via
  HeroUI's overlay state (react-aria handles inert / focus scope
  layering).

## Quick start

Prereqs: Node 22+ (Next.js 16's minimum), `pnpm`, and an OpenRouter API
key from <https://openrouter.ai/keys>.

```bash
pnpm install
pnpm dev
# open http://localhost:3000
```

In the sidebar:

1. Paste your OpenRouter key. It's stored in `localStorage` and forwarded
   as a `Bearer` token on simulator-generation requests — it never sits in
   any server-side persistence.
2. Open **Add models** and pick anywhere from 1 to a dozen models.
3. Hit **Start** at the top toolbar and watch the panels diverge.

If you're iterating on the prompt itself, `Clear all` in the cache modal
nukes every `.js` and `.trace.json` under `generated-simulators/`, so the
next add does a fresh generation against the new spec.

## Tech stack

| Layer | Pieces |
|---|---|
| Framework | Next.js 16 (app router, Turbopack), React 19 |
| UI | HeroUI v3, Tailwind v4, `react-markdown` + `remark-gfm`, custom dark theme |
| Runtime | Node 22 (server), Web Workers + OffscreenCanvas (browser) |
| Generation | OpenRouter `chat/completions` over SSE, per-model file cache on disk |

## Architecture

| Path | What lives here |
|---|---|
| `app/` | Next.js 16 app-router routes + SSE generation endpoint |
| `app/api/generate-simulator/` | POST endpoint that streams `attempt-start` / `assistant-message` / `correction` / `done` SSE events |
| `app/api/cache/` | GET inventory + DELETE single-slug for the on-disk cache |
| `app/api/models/` | Thin proxy to OpenRouter `/v1/models` |
| `components/` | React UI: simulator panels, picker, cache modal, conversation inspector, confirm dialog |
| `lib/route-handlers/` | Node-only generators that drive OpenRouter chat completions |
| `lib/prompt.ts` | The physics spec + interface contract sent to every model |
| `lib/cache.ts` + `cache-shared.ts` | `.js` + sidecar `.trace.json` cache (server vs client-safe split) |
| `lib/useBenchmarkOrchestrator.ts` | Single source of truth: selected models / API key / params / cache reload events |
| `public/workers/simulator-host.js` | OffscreenCanvas Web Worker host: instantiates each `createSimulator`, steps it, draws every frame |
| `generated-simulators/` | On-disk cache (gitignored) |

### How a generation round-trips

1. UI calls `POST /api/generate-simulator` with `{ model, force, messages? }`.
2. Server builds `[system, user]` from `lib/prompt.ts`, or starts from the
   client-supplied `messages` for runtime-error corrections (which always
   skip the cache).
3. For each attempt (max 5), server hits OpenRouter `chat/completions` and
   emits SSE events. Truncation or parse failure appends a corrective user
   message and retries. Success writes both the code and the transcript to
   `generated-simulators/` and emits a final `done`.
4. UI feeds events into the panel's `generating` status so the inspector
   shows the live transcript; on success it flips to `ready` with the new
   code.
5. The worker hot-swaps the simulator factory via `setCode` and starts
   stepping; the host renderer reads `getInfo()` every frame.

## Roadmap

- More physics problems (Lorenz attractor, N-body, 1D wave, Burgers'
  equation, ball-in-rotating-bowl).
- Per-problem reference simulator to compare each model's trajectory
  against, with a "drift over time" chart.
- Reproducible-seed RNG hook for problems that need stochastic inputs.
- Export a single problem's full transcript + code as a self-contained
  HTML page.

## Tests

End-to-end tests live under `tests/e2e/` and use **pytest + Playwright**.
They drive a real Chromium against a running dev server and save
screenshots to `e2e-screenshots/`.

```bash
pip install pytest pytest-playwright
playwright install chromium     # one-time
pnpm dev &                      # in another terminal
pnpm test:e2e
```

CI (lint + build) runs on every push and PR — see
[`.github/workflows/ci.yml`](.github/workflows/ci.yml).

## Contributing

PRs are welcome. See [`CONTRIBUTING.md`](CONTRIBUTING.md) for dev setup, the
PR checklist, and how to add a new physics problem. By participating you
agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

For security issues, please follow [`SECURITY.md`](SECURITY.md) instead of
opening a public issue.

## Acknowledgements

- **[Verdent](https://verdent.ai)** — agentic coding assistant used to build this project.
- **[OpenRouter](https://openrouter.ai)** — unified gateway to the ~365
  models this benchmark can drive.
- **[HeroUI](https://heroui.com)** — the React Aria–backed component
  library powering the UI.

## License

[MIT](LICENSE) © Physics Bench contributors.
