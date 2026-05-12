import {
  readCache,
  readCacheTrace,
  writeCache,
  writeCacheTrace,
} from "../cache.ts";
import { CodeExtractionError, extractSimulatorCode } from "../extract-code.ts";
import {
  generateSimulatorCode,
  getSimulatorMaxTokens,
  OpenRouterAuthError,
  OpenRouterRateLimitError,
  OpenRouterServerError,
  type ChatMessage,
  type GenerateSimulatorRaw,
  type TokenUsage,
} from "../openrouter.ts";
import { SIMULATOR_SYSTEM_PROMPT, SIMULATOR_USER_PROMPT } from "../prompt.ts";

export interface GenerateSimulatorResult {
  status: number;
  body: Record<string, unknown>;
  headers?: Record<string, string>;
}

export interface GenerateSimulatorInput {
  key: string | null;
  model: string | null | undefined;
  force: boolean;
  /**
   * Optional conversation continuation. When provided, the iteration loop
   * starts from this transcript instead of [system, user]. Callers use it
   * to feed runtime errors back in as a corrective `user` message so the
   * model can patch its own buggy code without losing prior context.
   *
   * Must end with a `user` role message (the new correction). Forces a
   * regenerate — the cache is never read when `messages` is set.
   */
  messages?: ChatMessage[];
}

/**
 * How many round-trips we'll attempt against the model before giving up.
 * Each attempt after the first appends a corrective user message that
 * explains why the previous output failed — that feedback is often enough
 * for the model to fix a structural problem on the next try. 5 gives weaker
 * models a few extra chances at the cost of a bounded token budget.
 */
const MAX_ATTEMPTS = 5;

/**
 * Streamed events the route handler emits while running a generation.
 * Consumers (SSE producer in the API route, or `runGenerateSimulator` which
 * collects them into a single final response) decide how to serialise them.
 */
export type GenerateEvent =
  | {
      type: "transcript-init";
      messages: ChatMessage[];
      maxAttempts: number;
    }
  | { type: "attempt-start"; attempt: number }
  | {
      type: "assistant-message";
      content: string;
      usage: TokenUsage | null;
      finishReason: string | null;
    }
  | {
      type: "correction";
      content: string;
      reason: "truncation" | "extraction";
    }
  | { type: "done"; result: GenerateSimulatorResult };

/**
 * Corrective user message we append when the previous turn was truncated.
 */
function correctionForTruncation(): string {
  const cap = getSimulatorMaxTokens();
  return `Your previous response was cut off at the ${cap}-token completion limit before you finished writing the simulator. The partial code cannot be used.

Try again with a MUCH more compact implementation:
- Remove ALL comments and inline explanations.
- Use short identifier names where reasonable.
- Skip any prose; the response must be a single \`\`\`js fence and nothing else.

The complete simulator must fit within the token limit. Respond now with the corrected code.`;
}

function correctionForExtraction(preview: string): string {
  const flattened = preview.slice(0, 300).replace(/\s+/g, " ").trim();
  return `Your previous response could not be parsed. Here is what we received (first 300 chars):

> ${flattened}${preview.length > 300 ? "..." : ""}

The host parses exactly one fenced code block. Respond with:

\`\`\`js
function createSimulator(params) {
  // ...
}
\`\`\`

- NO prose, headers, or commentary before or after the fence.
- First non-fence line MUST literally start with \`function createSimulator(\`.

Respond now with the corrected code.`;
}

function emptyUsage(): TokenUsage {
  return { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
}

function addUsage(acc: TokenUsage, next: TokenUsage | null): TokenUsage {
  if (!next) return acc;
  return {
    promptTokens: acc.promptTokens + next.promptTokens,
    completionTokens: acc.completionTokens + next.completionTokens,
    totalTokens: acc.totalTokens + next.totalTokens,
  };
}

/**
 * Streaming core for POST /api/generate-simulator. Yields a sequence of
 * `GenerateEvent`s and finally a single `done` event carrying the same
 * shape `runGenerateSimulator` historically returned. The SSE route
 * forwards each event to the client; the legacy `runGenerateSimulator`
 * wrapper just collects them into the final response.
 */
export async function* streamGenerateSimulator(
  input: GenerateSimulatorInput,
): AsyncGenerator<GenerateEvent, void, void> {
  const { key, force, messages: continuation } = input;
  if (!key) {
    yield { type: "done", result: { status: 400, body: { error: "missing_key" } } };
    return;
  }

  const model = typeof input.model === "string" ? input.model : "";
  if (!model) {
    yield { type: "done", result: { status: 400, body: { error: "missing_model" } } };
    return;
  }

  // Continuation mode (runtime-error correction etc.) always bypasses the
  // cache — the whole point is to regenerate. We also skip the cache when
  // `force` is set.
  const skipCache = force || (continuation != null && continuation.length > 0);

  // 1. Cache hit short-circuit. We also try to load the sidecar trace JSON
  // so the conversation inspector works for cached responses too. Missing
  // trace is fine — legacy cache entries simply won't have one.
  if (!skipCache) {
    try {
      const cached = await readCache(model);
      if (cached != null) {
        const trace = await readCacheTrace(model);
        const body: Record<string, unknown> = {
          code: cached,
          cached: true,
          model,
        };
        if (trace) {
          body.attempts = trace.attempts;
          body.transcript = trace.transcript;
          body.usage = trace.usage;
        }
        yield { type: "done", result: { status: 200, body } };
        return;
      }
    } catch (e: unknown) {
      const detail = e instanceof Error ? e.message : String(e);
      yield {
        type: "done",
        result: { status: 500, body: { error: "cache_read_failed", detail } },
      };
      return;
    }
  }

  // 2. Iteration loop with event streaming.
  // In continuation mode we start from the caller-supplied transcript (it
  // already contains the original system/user/assistant turns plus a new
  // user-role correction with the runtime error). Otherwise we begin fresh
  // with [system, user(initial prompt)].
  const messages: ChatMessage[] =
    continuation && continuation.length > 0
      ? continuation.map((m) => ({ role: m.role, content: m.content }))
      : [
          { role: "system", content: SIMULATOR_SYSTEM_PROMPT },
          { role: "user", content: SIMULATOR_USER_PROMPT },
        ];
  yield {
    type: "transcript-init",
    messages: [...messages],
    maxAttempts: MAX_ATTEMPTS,
  };

  let totalUsage: TokenUsage = emptyUsage();
  let lastExtractionPreview: string | null = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    yield { type: "attempt-start", attempt };

    let raw: GenerateSimulatorRaw;
    try {
      raw = await generateSimulatorCode(key, model, messages);
    } catch (e: unknown) {
      // Transport-level errors abort the loop — re-prompting won't help.
      if (e instanceof OpenRouterAuthError) {
        yield {
          type: "done",
          result: { status: 401, body: { error: "invalid_key" } },
        };
        return;
      }
      if (e instanceof OpenRouterRateLimitError) {
        yield {
          type: "done",
          result: {
            status: 429,
            body: { error: "rate_limited", retry_after: e.retryAfter },
          },
        };
        return;
      }
      const detail =
        e instanceof OpenRouterServerError || e instanceof Error
          ? e.message
          : String(e);
      yield {
        type: "done",
        result: {
          status: 502,
          body: {
            error: "upstream_error",
            detail,
            attempts: attempt - 1,
            transcript: messages,
            usage: totalUsage,
          },
        },
      };
      return;
    }

    // Record the model's response into the running transcript regardless of
    // outcome — the UI inspector wants to show every turn.
    messages.push({ role: "assistant", content: raw.content });
    totalUsage = addUsage(totalUsage, raw.usage);
    yield {
      type: "assistant-message",
      content: raw.content,
      usage: raw.usage,
      finishReason: raw.finishReason,
    };

    // Truncated → corrective retry if we have budget left, else surface
    // "truncated" with the full trace.
    if (raw.finishReason === "length") {
      if (attempt >= MAX_ATTEMPTS) {
        yield {
          type: "done",
          result: {
            status: 422,
            body: {
              error: "truncated",
              attempts: attempt,
              transcript: messages,
              usage: totalUsage,
            },
          },
        };
        return;
      }
      const correction = correctionForTruncation();
      messages.push({ role: "user", content: correction });
      yield { type: "correction", content: correction, reason: "truncation" };
      continue;
    }

    // Try to extract a complete `createSimulator` from the response.
    let code: string;
    try {
      code = extractSimulatorCode(raw.content);
    } catch (e: unknown) {
      if (e instanceof CodeExtractionError) {
        lastExtractionPreview = e.preview;
        if (attempt >= MAX_ATTEMPTS) {
          yield {
            type: "done",
            result: {
              status: 422,
              body: {
                error: "extraction_failed",
                model_response_preview: e.preview,
                attempts: attempt,
                transcript: messages,
                usage: totalUsage,
              },
            },
          };
          return;
        }
        const correction = correctionForExtraction(e.preview);
        messages.push({ role: "user", content: correction });
        yield { type: "correction", content: correction, reason: "extraction" };
        continue;
      }
      const detail = e instanceof Error ? e.message : String(e);
      yield {
        type: "done",
        result: {
          status: 422,
          body: {
            error: "extraction_failed",
            detail,
            attempts: attempt,
            transcript: messages,
            usage: totalUsage,
          },
        },
      };
      return;
    }

    // Success — cache the code and the transcript. Trace write is
    // best-effort; failing to persist it shouldn't fail the request when
    // the code itself already cached fine.
    try {
      await writeCache(model, code);
    } catch (e: unknown) {
      const detail = e instanceof Error ? e.message : String(e);
      yield {
        type: "done",
        result: { status: 500, body: { error: "cache_write_failed", detail } },
      };
      return;
    }
    try {
      await writeCacheTrace(model, {
        modelId: model,
        attempts: attempt,
        transcript: messages,
        usage: totalUsage,
        savedAt: Date.now(),
      });
    } catch {
      /* best-effort; missing trace just means no inspector on next cache hit */
    }

    yield {
      type: "done",
      result: {
        status: 200,
        body: {
          code,
          cached: false,
          model,
          raw_response_chars: raw.content.length,
          attempts: attempt,
          transcript: messages,
          usage: totalUsage,
        },
      },
    };
    return;
  }

  // Defensive — should be unreachable.
  yield {
    type: "done",
    result: {
      status: 500,
      body: {
        error: "extraction_failed",
        detail: "loop exhausted without resolution",
        model_response_preview: lastExtractionPreview ?? undefined,
        attempts: MAX_ATTEMPTS,
        transcript: messages,
        usage: totalUsage,
      },
    },
  };
}

/**
 * Legacy single-shot wrapper around `streamGenerateSimulator`. Drains the
 * event stream and returns only the final `done` result, so existing
 * callers (tests, anything that wants a single JSON blob) keep working
 * without change.
 */
export async function runGenerateSimulator(
  input: GenerateSimulatorInput,
): Promise<GenerateSimulatorResult> {
  let final: GenerateSimulatorResult | null = null;
  for await (const ev of streamGenerateSimulator(input)) {
    if (ev.type === "done") final = ev.result;
  }
  if (!final) {
    return {
      status: 500,
      body: { error: "no_done_event", detail: "stream ended without done" },
    };
  }
  return final;
}
