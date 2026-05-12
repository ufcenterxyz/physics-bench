"use client";

export type PlaybackControlsProps = {
  dt: number;
  onDtChange: (dt: number) => void;
};

// dt slider: linear slider position 0..1000 maps log-uniformly to
// 10^-3 .. 10^0  (0.001s .. 1.0s)
function sliderToDt(v: number): number {
  return Math.pow(10, -3 + (v / 1000) * 3);
}
function dtToSlider(dt: number): number {
  const x = Math.log10(dt);
  return Math.round(((x + 3) / 3) * 1000);
}

function formatDt(dt: number): string {
  if (dt >= 0.1) return dt.toFixed(3) + " s";
  if (dt >= 0.01) return dt.toFixed(4) + " s";
  return dt.toExponential(2) + " s";
}

export function PlaybackControls({ dt, onDtChange }: PlaybackControlsProps) {
  return (
    <div className="rounded-lg border border-separator bg-surface p-3">
      <div className="mb-1 flex items-center justify-between">
        <h3 className="text-xs uppercase tracking-wider text-muted">
          Integration step
        </h3>
        <span className="font-mono text-xs font-semibold text-accent">
          {formatDt(dt)}
        </span>
      </div>
      <input
        aria-label="dt"
        className="w-full accent-accent"
        max={1000}
        min={0}
        type="range"
        value={dtToSlider(dt)}
        onChange={(e) => onDtChange(sliderToDt(parseInt(e.target.value, 10)))}
      />
      <p className="mt-0.5 text-[10px] text-muted">
        log-scale, 1 ms — 1 s
      </p>
    </div>
  );
}
