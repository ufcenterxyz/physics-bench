# Contributing to Physics Bench

Thanks for your interest! This is a small project and PRs are welcome.

## Code of Conduct

By participating you agree to the [Contributor Covenant](CODE_OF_CONDUCT.md).
Be kind, assume good intent.

## Development setup

Prereqs:

- **Node 22+** (Next.js 16's minimum)
- **pnpm** (`npm i -g pnpm` if you don't have it)
- An **OpenRouter API key** from <https://openrouter.ai/keys> — only required
  to *generate* simulators; you can browse the UI without one.
- **Python 3.10+** + **Playwright** if you want to run the end-to-end tests
  (`pip install pytest pytest-playwright && playwright install chromium`).

```bash
git clone https://github.com/ufcenterxyz/physics-bench.git
cd physics-bench
pnpm install
cp .env.example .env.local   # optional; only needed if you want a custom HTTP-Referer
pnpm dev
# open http://localhost:3000
```

## Project layout

See the **Architecture** table in [`README.md`](README.md). The short version:

- `app/` — Next.js routes (UI + SSE generation endpoint + cache endpoints)
- `components/` — React UI (panels, picker, cache modal, inspector)
- `lib/` — server-side generators, prompt, cache, orchestrator hook
- `public/workers/simulator-host.js` — OffscreenCanvas worker host
- `generated-simulators/` — on-disk cache (committed so contributors share)

## Useful commands

| Command | What it does |
|---|---|
| `pnpm dev` | Next.js dev server with Turbopack |
| `pnpm build` | Production build (type-checks the whole app) |
| `pnpm start` | Run the production build locally |
| `pnpm lint` | ESLint with `--fix` |
| `pnpm test:e2e` | End-to-end pytest suite under `tests/e2e/` |

## Adding a new physics problem

The pipeline is intentionally general. To add (say) Lorenz or a 1D wave:

1. **Prompt + interface contract** — add the spec in `lib/prompt.ts` (what
   the model must export, what `getInfo()` must return, units, conventions).
2. **Host renderer** — extend `public/workers/simulator-host.js` to draw the
   new state. Models only compute state; the host always draws.
3. **Panel UI** — if the new problem needs different parameter sliders or a
   different aspect ratio, wire that through `components/`.
4. **PR notes** — include a one-paragraph description of what physical
   phenomenon the new problem is meant to expose (chaos? stiffness? shock
   formation?). That context makes review much easier.

When in doubt, mimic the double-pendulum wiring — it's the reference
implementation for every layer.

## Pull request checklist

Before opening a PR:

- [ ] `pnpm lint` passes
- [ ] `pnpm build` passes (this also runs `tsc`)
- [ ] If you touched generation/worker/cache, you ran the app end-to-end
      with at least one real model and confirmed it still works
- [ ] You did **not** commit secrets (OpenRouter keys, etc.)
- [ ] The PR description explains *why*, not just *what*

## Reporting bugs / requesting features

Use the issue templates under
<https://github.com/ufcenterxyz/physics-bench/issues/new/choose>.

For security issues, please follow [`SECURITY.md`](SECURITY.md) instead of
opening a public issue.
