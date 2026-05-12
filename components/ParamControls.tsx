"use client";

import { Input } from "@heroui/react";
import type { SimParams } from "@/lib/useSimulatorWorker";

type Field = {
  key: keyof SimParams;
  label: string;
  step?: string;
  unit?: string;
};

const FIELDS: Field[] = [
  { key: "m1", label: "m₁", step: "0.1", unit: "kg" },
  { key: "m2", label: "m₂", step: "0.1", unit: "kg" },
  { key: "L1", label: "L₁", step: "0.1", unit: "m" },
  { key: "L2", label: "L₂", step: "0.1", unit: "m" },
  { key: "mu", label: "μ", step: "0.005", unit: "friction" },
  { key: "g", label: "g", step: "0.1", unit: "m/s²" },
  { key: "theta1_0", label: "θ₁₀", step: "0.01", unit: "rad" },
  { key: "theta2_0", label: "θ₂₀", step: "0.01", unit: "rad" },
];

export type ParamControlsProps = {
  params: SimParams;
  onChange: (params: SimParams) => void;
};

export function ParamControls({ params, onChange }: ParamControlsProps) {
  return (
    <div className="rounded-lg border border-separator bg-surface p-4">
      <h3 className="mb-3 text-xs uppercase tracking-wider text-muted">
        Physical Parameters
      </h3>
      <div className="grid grid-cols-2 gap-3">
        {FIELDS.map((f) => (
          <label key={f.key} className="flex flex-col gap-1">
            <span className="text-xs text-muted">
              {f.label}{" "}
              {f.unit && (
                <span className="text-[10px] text-muted/70">({f.unit})</span>
              )}
            </span>
            <Input
              className="w-full rounded-md border border-separator bg-background px-2 py-1.5 text-sm font-mono text-foreground focus:border-accent focus:outline-none"
              step={f.step}
              type="number"
              value={Number.isFinite(params[f.key]) ? String(params[f.key]) : ""}
              onChange={(e) => {
                const v = parseFloat(
                  (e.target as HTMLInputElement).value,
                );
                if (Number.isFinite(v)) {
                  onChange({ ...params, [f.key]: v });
                }
              }}
            />
          </label>
        ))}
      </div>
    </div>
  );
}
