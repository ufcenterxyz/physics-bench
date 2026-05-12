// Shared types for Phase 3 multi-model orchestration.
//
// `ModelEntry` is the runtime row in the BenchmarkGrid; `ModelCatalogEntry` is
// the minimal projection we keep from OpenRouter's /v1/models response.

import type { SimInfo } from "./useSimulatorWorker";

export type GenerationErrorCode =
  | "missing_key"
  | "invalid_key"
  | "rate_limited"
  | "extraction_failed"
  | "upstream_error"
  | "truncated"
  | "unknown";

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

/** One turn of the model conversation, surfaced to the UI inspector. */
export interface TranscriptMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/**
 * Metadata about how a model arrived at its final result. Both successful
 * generation (after N tries) and a final error (after exhausting retries)
 * carry this so the UI can show "took 2 tries" or "failed after 3 tries"
 * and open the inspector to read the full transcript.
 */
export interface GenerationTrace {
  attempts: number;
  transcript: TranscriptMessage[];
  /** Cumulative usage summed across every attempt. */
  usage: TokenUsage | null;
}

export type ModelStatus =
  | { kind: "queued" }
  | {
      kind: "generating";
      /**
       * Live transcript built up as SSE events arrive. Null until the server
       * has sent the initial `transcript-init` event with the system + user
       * messages. `attempts` mirrors `trace.attempts` once the trace exists.
       */
      trace: GenerationTrace | null;
      currentAttempt: number;
      maxAttempts: number;
    }
  | { kind: "ready"; code: string; cached: boolean; trace: GenerationTrace | null }
  | {
      kind: "error";
      message: string;
      code: GenerationErrorCode;
      trace: GenerationTrace | null;
    }
  | { kind: "diverged" };

export type ModelEntry = {
  id: string;
  displayName: string;
  status: ModelStatus;
  info?: SimInfo | null;
};

export type ModelCatalogEntry = {
  id: string;
  name: string;
  provider: string; // derived from slug prefix, e.g. "anthropic/x" → "anthropic"
  contextLength: number | null;
  pricing?: {
    prompt?: string;
    completion?: string;
  };
};

/** Loose shape of one element of OpenRouter /v1/models `data` array. */
export type OpenRouterCatalogRow = {
  id?: string;
  name?: string;
  context_length?: number;
  pricing?: { prompt?: string; completion?: string };
};

export function normalizeCatalog(raw: unknown): ModelCatalogEntry[] {
  const obj = raw as { data?: unknown };
  const arr = Array.isArray(obj?.data) ? (obj!.data as OpenRouterCatalogRow[]) : [];
  const out: ModelCatalogEntry[] = [];
  for (const row of arr) {
    if (!row || typeof row.id !== "string") continue;
    const id = row.id;
    const provider = id.includes("/") ? id.slice(0, id.indexOf("/")) : "other";
    out.push({
      id,
      name: typeof row.name === "string" && row.name.length > 0 ? row.name : id,
      provider,
      contextLength:
        typeof row.context_length === "number" ? row.context_length : null,
      pricing: row.pricing
        ? { prompt: row.pricing.prompt, completion: row.pricing.completion }
        : undefined,
    });
  }
  return out;
}
