"use client";

import type { ReactNode } from "react";

// auto-fit lets each panel claim its natural minimum (≥400px) and split
// the remaining width evenly. With 1 panel it stretches full-width;
// with 2 it splits in half; and so on — no fixed col-count breakpoints needed.
export function BenchmarkGrid({ children }: { children: ReactNode }) {
  return (
    <div
      className="grid gap-3"
      style={{ gridTemplateColumns: "repeat(auto-fit, minmax(400px, 1fr))" }}
    >
      {children}
    </div>
  );
}
