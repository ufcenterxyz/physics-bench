"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type SimParams = {
  m1: number;
  m2: number;
  L1: number;
  L2: number;
  mu: number;
  g: number;
  theta1_0: number;
  theta2_0: number;
};

export type SimInfo = {
  t: number;
  theta1: number;
  theta2: number;
  omega1: number;
  omega2: number;
  KE: number;
  PE: number;
  dissipated: number;
  total: number;
  diverged?: boolean;
};

export type SimStatus = "idle" | "running" | "paused" | "diverged";

export type UseSimulatorWorker = {
  info: SimInfo | null;
  status: SimStatus;
  error: string | null;
  ready: boolean;
  start: () => void;
  pause: () => void;
  reset: () => void;
  step: () => void;
  setDt: (dt: number) => void;
  setSpeed: (speed: number) => void;
  setParams: (params: SimParams) => void;
};

type Options = {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  code: string;
  params: SimParams;
  dt: number;
  speed: number;
  /**
   * Gate worker creation. The worker is created the first time `enabled`
   * becomes true (with a non-empty `code`), then never re-created — because
   * transferControlToOffscreen() is one-shot per canvas element. Subsequent
   * `enabled` changes are ignored. Default: true.
   */
  enabled?: boolean;
};

// OffscreenCanvas can only be transferred ONCE per HTMLCanvasElement. The
// hook therefore creates exactly one worker for the lifetime of the canvas
// element and rebuilds the sim inside the worker via `setParams` rather than
// re-transferring. Changing `code` would require a fresh canvas — out of
// scope for Phase 1 (single reference simulator).
export function useSimulatorWorker(opts: Options): UseSimulatorWorker {
  const { canvasRef, code, params, dt, speed, enabled = true } = opts;

  const workerRef = useRef<Worker | null>(null);
  const transferredRef = useRef(false);
  const [info, setInfo] = useState<SimInfo | null>(null);
  const [status, setStatus] = useState<SimStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  // Init worker + transfer the OffscreenCanvas exactly once. Re-runs whenever
  // `enabled` flips true with a valid code, but the `transferredRef` guard
  // makes it idempotent.
  useEffect(() => {
    if (!enabled) return;
    if (!code) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (transferredRef.current) return;
    if (typeof window === "undefined") return;
    if (typeof (canvas as HTMLCanvasElement).transferControlToOffscreen !== "function") {
      setError(
        "OffscreenCanvas / transferControlToOffscreen is not supported in this browser.",
      );
      return;
    }

    const worker = new Worker("/workers/simulator-host.js");
    workerRef.current = worker;

    worker.onmessage = (e: MessageEvent) => {
      const m = e.data || {};
      if (m.type === "info") {
        setInfo(m.info as SimInfo);
        if (m.status) setStatus(m.status as SimStatus);
        if (m.info && m.info.diverged) setStatus("diverged");
        setReady(true);
      } else if (m.type === "status") {
        setStatus(m.status as SimStatus);
      } else if (m.type === "error") {
        setError(`[${m.where}] ${m.message}`);
      }
    };

    // Compute logical pixel size from the canvas. DPR is applied at this
    // boundary so the simulator draws in CSS pixels and stays crisp.
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const cssW = Math.max(1, Math.round(rect.width || canvas.clientWidth || 480));
    const cssH = Math.max(1, Math.round(rect.height || canvas.clientHeight || 480));
    const w = Math.round(cssW * dpr);
    const h = Math.round(cssH * dpr);

    const offscreen = (canvas as HTMLCanvasElement).transferControlToOffscreen();
    transferredRef.current = true;

    worker.postMessage(
      { type: "init", code, params, canvas: offscreen, w, h },
      [offscreen],
    );
    worker.postMessage({ type: "setDt", dt });
    worker.postMessage({ type: "setSpeed", speed });

    return () => {
      worker.terminate();
      workerRef.current = null;
    };
    // We intentionally exclude reactive deps below: the worker is created
    // once per canvas. Subsequent changes are pushed via `setParams`, `setDt`,
    // `setSpeed` effects. Re-run only when `enabled` or `code` (initial)
    // changes — the `transferredRef` guard makes re-entry idempotent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvasRef, enabled, code]);

  // Hot-swap the simulator code in the worker whenever `code` changes
  // post-init (e.g. after a runtime-error correction). The initial init
  // is handled by the effect above; this only runs for SUBSEQUENT changes.
  const lastCodeRef = useRef<string>("");
  useEffect(() => {
    if (!transferredRef.current) {
      lastCodeRef.current = code;
      return;
    }
    if (!code || code === lastCodeRef.current) return;
    lastCodeRef.current = code;
    setError(null);
    workerRef.current?.postMessage({ type: "setCode", code });
  }, [code]);

  // Push dt / speed / params changes into the worker.
  useEffect(() => {
    workerRef.current?.postMessage({ type: "setDt", dt });
  }, [dt]);

  useEffect(() => {
    workerRef.current?.postMessage({ type: "setSpeed", speed });
  }, [speed]);

  useEffect(() => {
    if (!ready) return;
    workerRef.current?.postMessage({ type: "setParams", params });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.m1, params.m2, params.L1, params.L2, params.mu, params.g, params.theta1_0, params.theta2_0, ready]);

  const start = useCallback(() => {
    workerRef.current?.postMessage({ type: "start" });
  }, []);
  const pause = useCallback(() => {
    workerRef.current?.postMessage({ type: "pause" });
  }, []);
  const reset = useCallback(() => {
    workerRef.current?.postMessage({ type: "reset" });
  }, []);
  const step = useCallback(() => {
    workerRef.current?.postMessage({ type: "step" });
  }, []);
  const setDt = useCallback((newDt: number) => {
    workerRef.current?.postMessage({ type: "setDt", dt: newDt });
  }, []);
  const setSpeed = useCallback((newSpeed: number) => {
    workerRef.current?.postMessage({ type: "setSpeed", speed: newSpeed });
  }, []);
  const setParams = useCallback((newParams: SimParams) => {
    workerRef.current?.postMessage({ type: "setParams", params: newParams });
  }, []);

  return {
    info,
    status,
    error,
    ready,
    start,
    pause,
    reset,
    step,
    setDt,
    setSpeed,
    setParams,
  };
}
