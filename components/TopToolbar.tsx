"use client";

import { Button } from "@heroui/react";

const SPEED_OPTIONS = [0.25, 0.5, 1, 2, 5];

export type ToolbarStats = {
  total: number;
  ready: number;
  generating: number;
  error: number;
  diverged: number;
};

export type TopToolbarProps = {
  stats: ToolbarStats;
  speed: number;
  playing: boolean;
  hasPanels: boolean;
  onSpeedChange: (speed: number) => void;
  onStart: () => void;
  onPause: () => void;
  onReset: () => void;
  onStep: () => void;
};

type Badge = {
  label: string;
  value: number;
  tone: "muted" | "success" | "warning" | "danger";
  show: boolean;
};

const TONE: Record<Badge["tone"], string> = {
  muted: "text-muted",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
};

export function TopToolbar({
  stats,
  speed,
  playing,
  hasPanels,
  onSpeedChange,
  onStart,
  onPause,
  onReset,
  onStep,
}: TopToolbarProps) {
  const badges: Badge[] = [
    { label: "panels", value: stats.total, tone: "muted", show: true },
    { label: "ready", value: stats.ready, tone: "success", show: stats.ready > 0 },
    { label: "gen", value: stats.generating, tone: "warning", show: stats.generating > 0 },
    { label: "err", value: stats.error, tone: "danger", show: stats.error > 0 },
    { label: "div", value: stats.diverged, tone: "danger", show: stats.diverged > 0 },
  ];

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-separator bg-surface px-3 py-2">
      <div className="flex items-center gap-2 font-mono text-[11px]">
        {badges
          .filter((b) => b.show)
          .map((b) => (
            <span key={b.label} className="inline-flex items-baseline gap-1">
              <span className={`text-sm font-semibold tabular-nums ${TONE[b.tone]}`}>
                {b.value}
              </span>
              <span className="text-[10px] uppercase tracking-wider text-muted">
                {b.label}
              </span>
            </span>
          ))}
        {stats.total >= 20 && (
          <span className="text-[10px] text-warning">
            ⚠ {stats.total} workers — perf may degrade
          </span>
        )}
      </div>

      <div className="ml-auto flex items-center gap-3">
        <div className="flex items-center gap-1">
          {playing ? (
            <Button
              isDisabled={!hasPanels}
              size="sm"
              variant="tertiary"
              onPress={onPause}
            >
              Pause
            </Button>
          ) : (
            <Button
              isDisabled={!hasPanels}
              size="sm"
              variant="primary"
              onPress={onStart}
            >
              Start
            </Button>
          )}
          <Button
            isDisabled={!hasPanels || playing}
            size="sm"
            variant="tertiary"
            onPress={onStep}
          >
            Step
          </Button>
          <Button
            isDisabled={!hasPanels}
            size="sm"
            variant="tertiary"
            onPress={onReset}
          >
            Reset
          </Button>
        </div>

        <div className="flex items-center gap-1 border-l border-separator pl-3">
          <span className="text-[10px] uppercase tracking-wider text-muted">
            speed
          </span>
          {SPEED_OPTIONS.map((s) => (
            <button
              key={s}
              className={`rounded px-1.5 py-0.5 font-mono text-[11px] transition-colors ${
                speed === s
                  ? "bg-accent/15 text-accent"
                  : "text-muted hover:text-foreground"
              }`}
              onClick={() => onSpeedChange(s)}
              type="button"
            >
              {s}×
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
