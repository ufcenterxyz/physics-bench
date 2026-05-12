"use client";

import { Button } from "@heroui/react";
import { useEffect, useRef } from "react";

import { useConfirm } from "./ConfirmDialog";
import { ConversationInspector, ConversationTrigger } from "./ConversationInspector";
import type { GenerationTrace, ModelEntry } from "@/lib/types";
import { useSimulatorWorker, type SimInfo, type SimParams } from "@/lib/useSimulatorWorker";

/** Format a token count as 412 / 1.2k / 16.0k for compact display. */
function fmtTokens(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "—";
  if (n < 1000) return String(n);
  if (n < 10_000) return (n / 1000).toFixed(1) + "k";
  return Math.round(n / 1000) + "k";
}

export type SimulatorPanelProps = {
  entry: ModelEntry;
  params: SimParams;
  dt: number;
  speed: number;
  playing: boolean;
  resetTicket: number;
  stepTicket: number;
  onRemove?: (id: string) => void;
  onRetry?: (id: string, opts?: { force?: boolean }) => void;
  onClearCache?: (id: string) => void;
  onRuntimeCorrect?: (id: string, errorMessage: string) => void;
  onInfo?: (id: string, info: SimInfo | null, diverged: boolean) => void;
};

function fmt(x: number | undefined | null, d = 4): string {
  if (x === undefined || x === null || !Number.isFinite(x)) return "NaN";
  const ax = Math.abs(x);
  if (ax >= 1e6 || (ax > 0 && ax < 1e-3)) return x.toExponential(2);
  return x.toFixed(d);
}

const STATUS_STYLE: Record<string, string> = {
  idle: "bg-surface text-muted border-separator",
  generating: "bg-warning/15 text-warning border-warning/30",
  ready: "bg-success/15 text-success border-success/30",
  running: "bg-success/15 text-success border-success/30",
  paused: "bg-warning/15 text-warning border-warning/30",
  diverged: "bg-danger/15 text-danger border-danger/30",
  error: "bg-danger/15 text-danger border-danger/30",
  queued: "bg-surface text-muted border-separator",
};

export function SimulatorPanel({
  entry,
  params,
  dt,
  speed,
  playing,
  resetTicket,
  stepTicket,
  onRemove,
  onRetry,
  onClearCache,
  onRuntimeCorrect,
  onInfo,
}: SimulatorPanelProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const confirm = useConfirm();

  const code =
    entry.status.kind === "ready" ? entry.status.code : null;

  // Only mount the worker once we have ready code. The hook keys off the
  // canvas ref, which is owned by this component for its full lifetime.
  const sim = useSimulatorWorker({
    canvasRef,
    code: code ?? "",
    params,
    dt,
    speed,
    enabled: code !== null,
  });

  // Resize the visible canvas square. OffscreenCanvas internal dimensions
  // are owned by the worker and untouched after init.
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    function sync() {
      if (!wrap || !canvas) return;
      const w = wrap.clientWidth;
      const size = Math.max(280, Math.min(560, w));
      canvas.style.width = size + "px";
      canvas.style.height = size + "px";
    }
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, []);

  // playing prop → start/pause.
  useEffect(() => {
    if (!sim.ready) return;
    if (playing) sim.start();
    else sim.pause();
  }, [playing, sim.ready, sim]);

  // Reset / step tickets.
  const lastReset = useRef(0);
  const lastStep = useRef(0);
  useEffect(() => {
    if (!sim.ready) return;
    if (resetTicket !== lastReset.current) {
      lastReset.current = resetTicket;
      if (resetTicket > 0) sim.reset();
    }
  }, [resetTicket, sim.ready, sim]);
  useEffect(() => {
    if (!sim.ready) return;
    if (stepTicket !== lastStep.current) {
      lastStep.current = stepTicket;
      if (stepTicket > 0) sim.step();
    }
  }, [stepTicket, sim.ready, sim]);

  // Bubble info up to orchestrator (stats + readouts) without storing per-frame
  // state in the parent (avoid React fan-out across 10 panels).
  useEffect(() => {
    if (!onInfo) return;
    onInfo(
      entry.id,
      sim.info,
      sim.status === "diverged" || (sim.info?.diverged ?? false),
    );
  }, [entry.id, sim.info, sim.status, onInfo]);

  // Status label.
  let statusKey: string = sim.status;
  let statusLabel: string = sim.status.charAt(0).toUpperCase() + sim.status.slice(1);
  if (entry.status.kind === "generating") {
    statusKey = "generating";
    statusLabel = "Generating";
  } else if (entry.status.kind === "error") {
    statusKey = "error";
    statusLabel = "Error";
  } else if (entry.status.kind === "queued") {
    statusKey = "queued";
    statusLabel = "Queued";
  }

  const I = sim.info;
  const bad = I ? !Number.isFinite(I.theta1) || !Number.isFinite(I.omega1) : false;
  const rows: [string, number | undefined][] = [
    ["t", I?.t],
    ["θ₁", I?.theta1],
    ["θ₂", I?.theta2],
    ["ω₁", I?.omega1],
    ["ω₂", I?.omega2],
    ["KE", I?.KE],
    ["PE", I?.PE],
    ["D", I?.dissipated],
    ["KE+PE+D", I?.total],
  ];

  const isLive = sim.status === "running";
  const isPending =
    entry.status.kind === "generating" || entry.status.kind === "queued";

  // Trace lives on generating (live), ready, and error states. Cached
  // responses have no trace — we render "cached" instead of attempt/token
  // info. During generation, `trace.transcript` grows event-by-event so
  // users can open the inspector mid-run.
  const trace: GenerationTrace | null =
    entry.status.kind === "ready" ||
    entry.status.kind === "error" ||
    entry.status.kind === "generating"
      ? entry.status.trace
      : null;
  const usage = trace?.usage ?? null;
  const attempts = trace?.attempts ?? 0;
  const isCached = entry.status.kind === "ready" && entry.status.cached;
  const isTruncated =
    entry.status.kind === "error" && entry.status.code === "truncated";
  const hasTranscript = !!trace && trace.transcript.length > 0;
  const currentAttempt =
    entry.status.kind === "generating" ? entry.status.currentAttempt : 0;
  const maxAttempts =
    entry.status.kind === "generating" ? entry.status.maxAttempts : 0;
  // The transcript opens with [system, user(initial prompt)]; every
  // subsequent user-role message is a correction we appended after a
  // failed attempt.
  const correctionCount = trace
    ? Math.max(0, trace.transcript.filter((m) => m.role === "user").length - 1)
    : 0;

  return (
    <div
      className={`flex flex-col gap-2 rounded-lg border border-separator bg-surface p-3 transition-shadow ${
        isLive ? "is-running" : ""
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-xs font-semibold text-foreground" title={entry.displayName}>
            {entry.displayName}
          </h3>
          <p className="truncate font-mono text-[10px] text-muted" title={entry.id}>
            {entry.id}
          </p>
          {(usage || isCached || attempts > 0) && (
            <p
              className="mt-0.5 truncate font-mono text-[10px] text-muted"
              title={
                (isCached ? "Served from cache · " : "") +
                (usage
                  ? `${attempts} attempt${attempts === 1 ? "" : "s"} · prompt ${usage.promptTokens} + completion ${usage.completionTokens} = ${usage.totalTokens} tokens`
                  : `${attempts} attempt${attempts === 1 ? "" : "s"}`)
              }
            >
              {isCached && (
                <span className="text-success">cached</span>
              )}
              {isCached && (attempts > 0 || usage) && " · "}
              {attempts > 0 && (
                <span className={attempts > 1 ? "text-warning" : ""}>
                  {attempts}×{" "}
                </span>
              )}
              {usage
                ? `${fmtTokens(usage.promptTokens)} → ${fmtTokens(usage.completionTokens)} tok`
                : !isCached && attempts > 0
                  ? `${attempts} attempt${attempts === 1 ? "" : "s"}`
                  : null}
            </p>
          )}
          {hasTranscript && trace && (
            <div className="mt-1">
              <ConversationInspector
                modelLabel={entry.displayName}
                trace={trace}
                trigger={<ConversationTrigger attempts={attempts} />}
              />
            </div>
          )}
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
            STATUS_STYLE[statusKey] ?? STATUS_STYLE.idle
          }`}
        >
          {(isLive || isPending) && (
            <span
              className={`pulse-dot inline-block h-1.5 w-1.5 rounded-full ${
                isLive ? "bg-success" : "bg-warning"
              }`}
            />
          )}
          {statusLabel}
        </span>
      </div>

      <div ref={wrapRef} className="relative flex w-full items-center justify-center">
        <canvas
          ref={canvasRef}
          className="block rounded-md bg-[#04040c]"
          style={{ width: 360, height: 360 }}
        />
        {entry.status.kind === "generating" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-md bg-background/80 px-4 text-center text-xs text-muted">
            {currentAttempt === 0 ? (
              <span>Generating simulator…</span>
            ) : (
              <span className="font-mono text-[11px] text-foreground">
                Attempt{" "}
                <span className="text-warning">{currentAttempt}</span>
                {maxAttempts > 0 ? ` / ${maxAttempts}` : ""}
                {correctionCount > 0 && (
                  <span className="text-muted">
                    {" "}
                    · {correctionCount} correction
                    {correctionCount === 1 ? "" : "s"}
                  </span>
                )}
              </span>
            )}
            {usage && (
              <span className="font-mono text-[10px] text-muted">
                {fmtTokens(usage.promptTokens)} →{" "}
                {fmtTokens(usage.completionTokens)} tok
              </span>
            )}
            <span className="shimmer-bar h-0.5 w-2/3 rounded-full" />
            {hasTranscript && trace && (
              <ConversationInspector
                modelLabel={entry.displayName}
                trace={trace}
                trigger={
                  <button
                    type="button"
                    className="rounded-md border border-separator bg-surface/80 px-2 py-1 font-mono text-[10px] text-foreground transition-colors hover:bg-surface"
                  >
                    view conversation so far
                  </button>
                }
              />
            )}
          </div>
        )}
        {entry.status.kind === "error" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 rounded-md bg-background/90 px-4 text-center text-xs text-danger">
            {isTruncated ? (
              <>
                <span className="font-semibold">Response truncated</span>
                <span className="text-[10px] text-foreground/80">
                  Model hit the max_tokens cap on every attempt.
                </span>
                {usage && (
                  <span className="font-mono text-[10px] text-muted">
                    used {fmtTokens(usage.completionTokens)} completion
                    {" / "}
                    {fmtTokens(usage.promptTokens)} prompt across {attempts}{" "}
                    attempt{attempts === 1 ? "" : "s"}
                  </span>
                )}
                <span className="text-[10px] text-muted">
                  Try a different model, or raise the cap.
                </span>
              </>
            ) : (
              <>
                <span className="font-semibold">{entry.status.code}</span>
                <span className="break-all text-[10px] text-muted">
                  {entry.status.message}
                </span>
                {(usage || attempts > 0) && (
                  <span className="font-mono text-[10px] text-muted">
                    {attempts > 0 && `${attempts} attempt${attempts === 1 ? "" : "s"}`}
                    {attempts > 0 && usage && " · "}
                    {usage &&
                      `${fmtTokens(usage.promptTokens)} → ${fmtTokens(usage.completionTokens)} tok`}
                  </span>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {sim.error && (
        <div className="flex flex-col gap-1.5 rounded-md border border-danger/40 bg-danger/10 p-2 text-[10px] text-danger">
          <span className="font-mono">{sim.error}</span>
          {entry.status.kind === "ready" && onRuntimeCorrect && (
            <div className="flex justify-end">
              <Button
                size="sm"
                variant="danger-soft"
                onPress={() => onRuntimeCorrect(entry.id, sim.error!)}
                aria-label="Send the runtime error back to the model as a correction"
              >
                Re-fix with error
              </Button>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 font-mono text-[10px]">
        {rows.map(([k, v]) => (
          <div
            key={k}
            className="flex items-baseline justify-between border-b border-separator/40 py-0.5"
          >
            <span className="text-muted">{k}</span>
            <span className={bad ? "text-danger" : "text-accent"}>{fmt(v)}</span>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-end gap-1">
        {entry.status.kind === "error" && onRetry && (
          <Button size="sm" variant="tertiary" onPress={() => onRetry(entry.id)}>
            Retry
          </Button>
        )}
        {entry.status.kind === "ready" && onClearCache && (
          <Button
            size="sm"
            variant="tertiary"
            onPress={() => {
              void (async () => {
                const ok = await confirm({
                  title: `Clear cache for "${entry.displayName}"?`,
                  message:
                    "The on-disk .js and .trace.json files are removed. The running simulator on this panel keeps executing the in-memory code.",
                  confirmLabel: "Clear cache",
                  danger: true,
                });
                if (ok) onClearCache(entry.id);
              })();
            }}
            aria-label="Delete the on-disk cache file for this model (keeps the running simulator)"
          >
            Clear cache
          </Button>
        )}
        {entry.status.kind === "ready" && onRetry && (
          <Button
            size="sm"
            variant="tertiary"
            onPress={() => onRetry(entry.id, { force: true })}
            aria-label={
              isCached
                ? "Bypass cache and regenerate"
                : "Discard this result and regenerate"
            }
          >
            Re-run
          </Button>
        )}
        {onRemove && (
          <Button size="sm" variant="tertiary" onPress={() => onRemove(entry.id)}>
            Remove
          </Button>
        )}
      </div>
    </div>
  );
}
