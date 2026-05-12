"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { slugify } from "./cache-shared";
import {
  normalizeCatalog,
  type ModelCatalogEntry,
  type ModelEntry,
  type TranscriptMessage,
} from "./types";
import { generateSimulator } from "./useModelGeneration";
import type { SimParams } from "./useSimulatorWorker";

/**
 * Wrap a worker runtime error in a user-role correction message that
 * tells the model exactly what went wrong and what shape to respond
 * with. Mirrors the tone of the extraction/truncation correctors so
 * the model has a consistent "you broke X, fix it" pattern to follow.
 */
function buildRuntimeCorrection(errorMessage: string): string {
  return `Your previous simulator code ran but threw a runtime error inside the host worker:

\`\`\`
${errorMessage}
\`\`\`

The complete previous code is the assistant turn directly above. Inspect it for the bug (NaN propagation, divide-by-zero in the normal-force solve, undefined property access, broken state on \`reset\`, wrong sign in the equations of motion, etc.) and respond with a corrected FULL replacement implementation.

Same rules apply:
- A single \`\`\`js fenced code block, nothing else before or after it.
- First non-fence line MUST literally start with \`function createSimulator(\`.
- Same \`{ step, getInfo, reset }\` interface. No \`draw\` method — the host renders.
- Keep the angle convention (θ from down-vertical, CCW positive). The host renders from \`getInfo().theta1/theta2\` directly.

Respond now with the corrected code.`;
}

const STORAGE_KEY = "dp-benchmark.openrouter-key";

export const DEFAULT_PARAMS: SimParams = {
  m1: 1.0,
  m2: 1.0,
  L1: 1.0,
  L2: 1.0,
  mu: 0.05,
  g: 9.81,
  theta1_0: Math.PI / 2,
  theta2_0: Math.PI,
};

export type CatalogStatus = "idle" | "loading" | "ready" | "error";

export type Orchestrator = ReturnType<typeof useBenchmarkOrchestrator>;

export function useBenchmarkOrchestrator() {
  const [apiKey, setApiKeyState] = useState<string>("");
  const [catalog, setCatalog] = useState<ModelCatalogEntry[]>([]);
  const [catalogStatus, setCatalogStatus] = useState<CatalogStatus>("idle");
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [models, setModels] = useState<ModelEntry[]>([]);
  const [params, setParams] = useState<SimParams>(DEFAULT_PARAMS);
  const [dt, setDt] = useState(0.01);
  const [speed, setSpeed] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [resetTicket, setResetTicket] = useState(0);
  const [stepTicket, setStepTicket] = useState(0);
  /**
   * Bumped whenever a generation completes (success OR error) so the
   * sidebar's `CacheList` can re-fetch the on-disk inventory without us
   * having to thread a refresh callback through to it.
   */
  const [cacheReloadTicket, setCacheReloadTicket] = useState(0);
  const bumpCache = useCallback(() => {
    setCacheReloadTicket((t) => t + 1);
  }, []);

  // Persistent key: hydrate once on mount.
  useEffect(() => {
    try {
      const v = window.localStorage.getItem(STORAGE_KEY);
      if (v) setApiKeyState(v);
    } catch {
      /* ignore */
    }
  }, []);

  const setApiKey = useCallback((k: string) => {
    setApiKeyState(k);
    try {
      if (k) window.localStorage.setItem(STORAGE_KEY, k);
      else window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }, []);

  // Catalog fetch — does not require an API key; key (if any) is forwarded.
  const refreshCatalog = useCallback(async () => {
    setCatalogStatus("loading");
    setCatalogError(null);
    try {
      const headers: Record<string, string> = {};
      if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
      const res = await fetch("/api/models", { headers });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setCatalogStatus("error");
        const msg =
          (body && typeof body.error === "string" && body.error) ||
          `HTTP ${res.status}`;
        setCatalogError(msg);
        return;
      }
      const norm = normalizeCatalog(body);
      setCatalog(norm);
      setCatalogStatus("ready");
    } catch (e) {
      setCatalogStatus("error");
      setCatalogError(e instanceof Error ? e.message : String(e));
    }
  }, [apiKey]);

  // Auto-fetch catalog on first mount, then again whenever the API key
  // changes (personalised pricing/availability).
  useEffect(() => {
    void refreshCatalog();
  }, [refreshCatalog]);

  // Mutating helpers -- all model updates go through this set-by-id helper.
  const updateModel = useCallback(
    (id: string, patch: Partial<ModelEntry> | ((m: ModelEntry) => ModelEntry)) => {
      setModels((prev) =>
        prev.map((m) =>
          m.id === id
            ? typeof patch === "function"
              ? patch(m)
              : { ...m, ...patch }
            : m,
        ),
      );
    },
    [],
  );

  const addModel = useCallback(
    (id: string, displayName: string) => {
      setModels((prev) => {
        if (prev.some((m) => m.id === id)) return prev;
        return [
          ...prev,
          {
            id,
            displayName,
            status: {
              kind: "generating",
              trace: null,
              currentAttempt: 0,
              maxAttempts: 5,
            },
          } satisfies ModelEntry,
        ];
      });
      // Fire-and-forget generation. SSE events update the entry's
      // generating status so the UI can show "Attempt 2/5" etc. mid-run.
      void (async () => {
        const r = await generateSimulator(apiKey, id, {
          onProgress: (snap) => {
            updateModel(id, (m) =>
              m.status.kind === "generating"
                ? {
                    ...m,
                    status: {
                      kind: "generating",
                      trace: snap.trace,
                      currentAttempt: snap.currentAttempt,
                      maxAttempts: snap.maxAttempts,
                    },
                  }
                : m,
            );
          },
        });
        if (r.ok) {
          updateModel(id, {
            status: {
              kind: "ready",
              code: r.code,
              cached: r.cached,
              trace: r.trace,
            },
          });
        } else {
          updateModel(id, {
            status: {
              kind: "error",
              code: r.code,
              message: r.message,
              trace: r.trace,
            },
          });
        }
        bumpCache();
      })();
    },
    [apiKey, models, updateModel, bumpCache],
  );

  const removeModel = useCallback((id: string) => {
    setModels((prev) => prev.filter((m) => m.id !== id));
  }, []);

  const retryModel = useCallback(
    (id: string, opts?: { force?: boolean }) => {
      const entry = models.find((m) => m.id === id);
      if (!entry) return;
      updateModel(id, {
        status: {
          kind: "generating",
          trace: null,
          currentAttempt: 0,
          maxAttempts: 5,
        },
      });
      void (async () => {
        const r = await generateSimulator(apiKey, id, {
          force: opts?.force === true,
          onProgress: (snap) => {
            updateModel(id, (m) =>
              m.status.kind === "generating"
                ? {
                    ...m,
                    status: {
                      kind: "generating",
                      trace: snap.trace,
                      currentAttempt: snap.currentAttempt,
                      maxAttempts: snap.maxAttempts,
                    },
                  }
                : m,
            );
          },
        });
        if (r.ok) {
          updateModel(id, {
            status: {
              kind: "ready",
              code: r.code,
              cached: r.cached,
              trace: r.trace,
            },
          });
        } else {
          updateModel(id, {
            status: {
              kind: "error",
              code: r.code,
              message: r.message,
              trace: r.trace,
            },
          });
        }
        bumpCache();
      })();
    },
    [apiKey, models, updateModel, bumpCache],
  );

  /**
   * Feed a worker runtime error back to the model as a corrective `user`
   * message appended to the existing transcript. The server-side iteration
   * loop kicks off again from that point so the model can patch its own
   * code without losing prior context (system prompt, history, prior
   * corrections, prior assistant turns). The successful new code is
   * cached, overwriting the broken version.
   */
  const runtimeCorrect = useCallback(
    (id: string, errorMessage: string) => {
      const entry = modelsRef.current.find((m) => m.id === id);
      if (!entry) return;
      if (entry.status.kind !== "ready") return;
      const trace = entry.status.trace;
      if (!trace || trace.transcript.length === 0) {
        // No transcript to continue from (e.g. legacy cache without
        // sidecar). Fall back to a fresh forced regen.
        void (async () => {
          await Promise.resolve();
          retryModel(id, { force: true });
        })();
        return;
      }
      const correction = buildRuntimeCorrection(errorMessage);
      const continuation: TranscriptMessage[] = [
        ...trace.transcript,
        { role: "user", content: correction },
      ];
      updateModel(id, {
        status: {
          kind: "generating",
          trace: {
            attempts: trace.attempts,
            transcript: continuation,
            usage: trace.usage,
          },
          currentAttempt: 0,
          maxAttempts: 5,
        },
      });
      void (async () => {
        const r = await generateSimulator(apiKey, id, {
          messages: continuation,
          onProgress: (snap) => {
            updateModel(id, (m) =>
              m.status.kind === "generating"
                ? {
                    ...m,
                    status: {
                      kind: "generating",
                      trace: snap.trace,
                      currentAttempt: snap.currentAttempt,
                      maxAttempts: snap.maxAttempts,
                    },
                  }
                : m,
            );
          },
        });
        if (r.ok) {
          updateModel(id, {
            status: {
              kind: "ready",
              code: r.code,
              cached: r.cached,
              trace: r.trace,
            },
          });
        } else {
          updateModel(id, {
            status: {
              kind: "error",
              code: r.code,
              message: r.message,
              trace: r.trace,
            },
          });
        }
        bumpCache();
      })();
    },
    [apiKey, updateModel, retryModel, bumpCache],
  );

  /**
   * Delete just the on-disk cache file for `id`. Does NOT touch the panel
   * — the running simulator keeps executing the code already in memory.
   * Use `retryModel(id, { force: true })` if you want regeneration too.
   */
  const clearCache = useCallback(
    async (id: string) => {
      try {
        await fetch(`/api/cache?slug=${encodeURIComponent(slugify(id))}`, {
          method: "DELETE",
        });
      } catch {
        /* surfaced via the cache list refresh below */
      }
      bumpCache();
    },
    [bumpCache],
  );

  const reportInfo = useCallback(
    (id: string, info: ModelEntry["info"], diverged: boolean) => {
      setModels((prev) =>
        prev.map((m) => {
          if (m.id !== id) return m;
          const nextStatus =
            diverged && m.status.kind !== "diverged" ? { kind: "diverged" as const } : m.status;
          return { ...m, info, status: nextStatus };
        }),
      );
    },
    [],
  );

  const setParam = useCallback(
    <K extends keyof SimParams>(k: K, v: SimParams[K]) => {
      setParams((p) => ({ ...p, [k]: v }));
    },
    [],
  );

  const start = useCallback(() => setPlaying(true), []);
  const pause = useCallback(() => setPlaying(false), []);
  const reset = useCallback(() => {
    setPlaying(false);
    setResetTicket((t) => t + 1);
  }, []);
  const step = useCallback(() => {
    setPlaying(false);
    setStepTicket((t) => t + 1);
  }, []);

  // Stats for the top bar.
  const stats = useMemo(() => {
    let generating = 0;
    let ready = 0;
    let error = 0;
    let diverged = 0;
    for (const m of models) {
      switch (m.status.kind) {
        case "generating":
          generating++;
          break;
        case "ready":
          ready++;
          break;
        case "error":
          error++;
          break;
        case "diverged":
          diverged++;
          break;
      }
    }
    return { total: models.length, generating, ready, error, diverged };
  }, [models]);

  // Stable ref of latest models for callers that want non-reactive reads.
  const modelsRef = useRef(models);
  modelsRef.current = models;

  return {
    apiKey,
    setApiKey,
    catalog,
    catalogStatus,
    catalogError,
    refreshCatalog,
    models,
    addModel,
    removeModel,
    retryModel,
    runtimeCorrect,
    clearCache,
    reportInfo,
    params,
    setParam,
    setParams,
    dt,
    setDt,
    speed,
    setSpeed,
    playing,
    start,
    pause,
    reset,
    step,
    resetTicket,
    stepTicket,
    stats,
    cacheReloadTicket,
    bumpCacheReload: bumpCache,
  };
}
