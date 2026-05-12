"use client";

import { Toast } from "@heroui/react";
import { useCallback } from "react";

import { BenchmarkGrid } from "@/components/BenchmarkGrid";
import { CacheList } from "@/components/CacheList";
import { KeyInput } from "@/components/KeyInput";
import { ModelPicker } from "@/components/ModelPicker";
import { ParamControls } from "@/components/ParamControls";
import { PlaybackControls } from "@/components/PlaybackControls";
import { SimulatorPanel } from "@/components/SimulatorPanel";
import { TopToolbar } from "@/components/TopToolbar";
import { useBenchmarkOrchestrator } from "@/lib/useBenchmarkOrchestrator";

export default function Home() {
  const o = useBenchmarkOrchestrator();

  const hasPanels = o.models.length > 0;

  const handleAdd = useCallback(
    (id: string, displayName: string) => {
      if (!o.apiKey) {
        Toast.toast.warning("Please enter your OpenRouter API key first");
        return;
      }
      o.addModel(id, displayName);
    },
    [o],
  );

  return (
    <section className="grid gap-4 py-2 md:h-full md:min-h-0 md:grid-cols-[300px_minmax(0,1fr)]">
      <aside className="flex flex-col gap-3 md:min-h-0 md:overflow-y-auto md:pr-1">
        <KeyInput
          apiKey={o.apiKey}
          onChange={o.setApiKey}
          onSaved={() => void o.refreshCatalog()}
        />

        <ModelPicker
          catalog={o.catalog}
          catalogError={o.catalogError}
          catalogStatus={o.catalogStatus}
          hasApiKey={Boolean(o.apiKey)}
          selected={o.models}
          onAdd={handleAdd}
          onRefresh={() => void o.refreshCatalog()}
          onRemove={o.removeModel}
          onRequireKey={() =>
            Toast.toast.warning("Please enter your OpenRouter API key first")
          }
        />

        <CacheList
          catalog={o.catalog}
          reloadTicket={o.cacheReloadTicket}
          selected={o.models}
          onAdd={handleAdd}
        />

        <ParamControls params={o.params} onChange={o.setParams} />
        <PlaybackControls dt={o.dt} onDtChange={o.setDt} />
      </aside>

      <div className="flex min-w-0 flex-col gap-3 md:min-h-0">
        <TopToolbar
          hasPanels={hasPanels}
          playing={o.playing}
          speed={o.speed}
          stats={o.stats}
          onPause={o.pause}
          onReset={o.reset}
          onSpeedChange={o.setSpeed}
          onStart={o.start}
          onStep={o.step}
        />

        <div className="md:min-h-0 md:flex-1 md:overflow-y-auto md:pr-1">
          {!hasPanels ? (
            <EmptyState hasApiKey={Boolean(o.apiKey)} />
          ) : (
            <BenchmarkGrid>
              {o.models.map((entry) => (
                <SimulatorPanel
                  key={entry.id}
                  dt={o.dt}
                  entry={entry}
                  params={o.params}
                  playing={o.playing}
                  resetTicket={o.resetTicket}
                  speed={o.speed}
                  stepTicket={o.stepTicket}
                  onClearCache={(id) => void o.clearCache(id)}
                  onInfo={o.reportInfo}
                  onRemove={o.removeModel}
                  onRetry={o.retryModel}
                  onRuntimeCorrect={o.runtimeCorrect}
                />
              ))}
            </BenchmarkGrid>
          )}
        </div>
      </div>
    </section>
  );
}

function EmptyState({ hasApiKey }: { hasApiKey: boolean }) {
  const steps: { n: number; label: string; done: boolean }[] = [
    { n: 1, label: "Paste your OpenRouter API key", done: hasApiKey },
    { n: 2, label: "Open the picker and add one or more models", done: false },
    { n: 3, label: "Press Start — watch them diverge", done: false },
  ];

  return (
    <div className="grid h-full place-items-center">
      <div className="flex max-w-xl flex-col items-center gap-6 rounded-2xl border border-separator/60 bg-surface/40 p-10 text-center backdrop-blur">
        <PendulumArt />

        <div>
          <h2 className="gradient-text text-2xl font-bold tracking-tight">
            Race the chaos
          </h2>
          <p className="mt-2 text-sm text-muted">
            Pit LLM-generated double-pendulum simulators against each other.
            Same parameters, same dt — they will diverge in seconds.
          </p>
        </div>

        <ol className="flex w-full flex-col gap-2">
          {steps.map((s) => (
            <li key={s.n} className="flex items-center gap-3 text-sm">
              <span
                className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold ${
                  s.done
                    ? "border-success/40 bg-success/15 text-success"
                    : "border-separator bg-background text-muted"
                }`}
              >
                {s.done ? "✓" : s.n}
              </span>
              <span
                className={
                  s.done
                    ? "text-muted line-through"
                    : "text-left text-foreground"
                }
              >
                {s.label}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

function PendulumArt() {
  return (
    <svg
      aria-hidden
      className="h-32 w-32"
      fill="none"
      viewBox="-60 -10 120 120"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id="rod1" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="#22d3ee" />
          <stop offset="100%" stopColor="#a78bfa" />
        </linearGradient>
        <linearGradient id="rod2" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="#a78bfa" />
          <stop offset="100%" stopColor="#f472b6" />
        </linearGradient>
        <radialGradient id="bob" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fff" stopOpacity="0.9" />
          <stop offset="60%" stopColor="#f472b6" />
          <stop offset="100%" stopColor="#a78bfa" />
        </radialGradient>
      </defs>

      <circle cx="0" cy="0" r="2.5" fill="#94a3b8" />

      <g className="swing-1">
        <line
          stroke="url(#rod1)"
          strokeLinecap="round"
          strokeWidth="2.5"
          x1="0"
          x2="0"
          y1="0"
          y2="42"
        />
        <circle cx="0" cy="42" fill="url(#bob)" r="6" />
        <g style={{ transform: "translate(0px, 42px)" }}>
          <g className="swing-2">
            <line
              stroke="url(#rod2)"
              strokeLinecap="round"
              strokeWidth="2.5"
              x1="0"
              x2="0"
              y1="0"
              y2="42"
            />
            <circle cx="0" cy="42" fill="url(#bob)" r="7" />
          </g>
        </g>
      </g>
    </svg>
  );
}
