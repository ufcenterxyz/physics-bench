"use client";

import type {
  GenerationErrorCode,
  GenerationTrace,
  TokenUsage,
  TranscriptMessage,
} from "./types";

export type GenerateResponse =
  | { ok: true; code: string; cached: boolean; trace: GenerationTrace | null }
  | {
      ok: false;
      code: GenerationErrorCode;
      message: string;
      trace: GenerationTrace | null;
    };

/**
 * Snapshot of in-flight generation state pushed to the orchestrator as SSE
 * events arrive. `trace` accumulates messages as they're emitted; the
 * orchestrator copies this into the entry's `generating` status so the UI
 * can render attempt counters and let the user open the inspector mid-run.
 */
export interface GenerateProgress {
  trace: GenerationTrace;
  currentAttempt: number;
  maxAttempts: number;
}

export interface GenerateOptions {
  force?: boolean;
  signal?: AbortSignal;
  onProgress?: (snapshot: GenerateProgress) => void;
  /**
   * Optional conversation continuation. When set, the server starts the
   * iteration loop from this transcript (must end with a `user` correction
   * message describing what to fix) instead of the default system+user
   * prompts. Used for runtime-error corrections.
   */
  messages?: TranscriptMessage[];
}

function parseUsage(body: unknown): TokenUsage | null {
  if (!body || typeof body !== "object") return null;
  const u = (body as { usage?: unknown }).usage;
  if (!u || typeof u !== "object") return null;
  const obj = u as Record<string, unknown>;
  const promptTokens = Number(obj.promptTokens ?? obj.prompt_tokens ?? 0);
  const completionTokens = Number(
    obj.completionTokens ?? obj.completion_tokens ?? 0,
  );
  const totalTokens = Number(
    obj.totalTokens ?? obj.total_tokens ?? promptTokens + completionTokens,
  );
  if (
    !Number.isFinite(promptTokens) ||
    !Number.isFinite(completionTokens) ||
    !Number.isFinite(totalTokens)
  ) {
    return null;
  }
  return { promptTokens, completionTokens, totalTokens };
}

function parseTranscript(body: unknown): TranscriptMessage[] {
  if (!body || typeof body !== "object") return [];
  const t = (body as { transcript?: unknown }).transcript;
  if (!Array.isArray(t)) return [];
  const out: TranscriptMessage[] = [];
  for (const m of t) {
    if (!m || typeof m !== "object") continue;
    const role = (m as { role?: unknown }).role;
    const content = (m as { content?: unknown }).content;
    if (
      (role === "system" || role === "user" || role === "assistant") &&
      typeof content === "string"
    ) {
      out.push({ role, content });
    }
  }
  return out;
}

function parseTrace(body: unknown): GenerationTrace | null {
  if (!body || typeof body !== "object") return null;
  const attemptsRaw = (body as { attempts?: unknown }).attempts;
  const attempts = typeof attemptsRaw === "number" ? attemptsRaw : 0;
  const transcript = parseTranscript(body);
  const usage = parseUsage(body);
  if (attempts === 0 && transcript.length === 0 && !usage) return null;
  return { attempts, transcript, usage };
}

const CODE_MAP: Record<string, GenerationErrorCode> = {
  missing_key: "missing_key",
  invalid_key: "invalid_key",
  rate_limited: "rate_limited",
  extraction_failed: "extraction_failed",
  upstream_error: "upstream_error",
  truncated: "truncated",
};

/**
 * Parse one SSE event block (lines like `event: NAME\ndata: JSON`). Returns
 * `{ name, data }` or null on malformed input.
 */
function parseSseEvent(block: string): { name: string; data: unknown } | null {
  let name = "message";
  const dataLines: string[] = [];
  for (const line of block.split("\n")) {
    if (line.startsWith("event:")) {
      name = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trim());
    }
  }
  if (dataLines.length === 0) return null;
  const dataStr = dataLines.join("\n");
  try {
    return { name, data: JSON.parse(dataStr) };
  } catch {
    return null;
  }
}

/**
 * Streamed call to `/api/generate-simulator`. The server returns an SSE
 * stream; we parse it incrementally so the caller's `onProgress` callback
 * can update UI on each `attempt-start` / `assistant-message` / `correction`
 * event. The final `done` event determines success/failure.
 */
export async function generateSimulator(
  apiKey: string,
  modelId: string,
  opts?: GenerateOptions,
): Promise<GenerateResponse> {
  if (!apiKey) {
    return {
      ok: false,
      code: "missing_key",
      message: "OpenRouter API key required.",
      trace: null,
    };
  }

  let res: Response;
  try {
    res = await fetch("/api/generate-simulator", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: modelId,
        force: opts?.force === true,
        messages: opts?.messages,
      }),
      signal: opts?.signal,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      code: "unknown",
      message: `network error: ${message}`,
      trace: null,
    };
  }

  if (!res.body) {
    return {
      ok: false,
      code: "unknown",
      message: `No response body (status ${res.status}).`,
      trace: null,
    };
  }

  // Running snapshot we push to onProgress on every state-changing event.
  const trace: GenerationTrace = { attempts: 0, transcript: [], usage: null };
  let currentAttempt = 0;
  let maxAttempts = 5;
  const emit = () =>
    opts?.onProgress?.({
      trace: {
        attempts: trace.attempts,
        transcript: [...trace.transcript],
        usage: trace.usage ? { ...trace.usage } : null,
      },
      currentAttempt,
      maxAttempts,
    });

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalEvent: { result: { status: number; body: any } } | null = null;

  while (!finalEvent) {
    let chunk: ReadableStreamReadResult<Uint8Array>;
    try {
      chunk = await reader.read();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      return {
        ok: false,
        code: "unknown",
        message: `stream read error: ${message}`,
        trace: trace.transcript.length > 0 ? trace : null,
      };
    }
    if (chunk.done) break;
    buffer += decoder.decode(chunk.value, { stream: true });

    let sep: number;
    while ((sep = buffer.indexOf("\n\n")) !== -1) {
      const block = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      const ev = parseSseEvent(block);
      if (!ev) continue;
      const data = ev.data as Record<string, unknown>;
      switch (ev.name) {
        case "transcript-init": {
          const msgs = Array.isArray(data.messages)
            ? (data.messages as unknown[])
                .map((m) => (m && typeof m === "object" ? m : null))
                .filter((m): m is { role: string; content: string } => {
                  if (!m) return false;
                  const r = (m as { role?: unknown }).role;
                  const c = (m as { content?: unknown }).content;
                  return (
                    (r === "system" || r === "user" || r === "assistant") &&
                    typeof c === "string"
                  );
                })
                .map(
                  (m) =>
                    ({
                      role: m.role,
                      content: m.content,
                    }) as TranscriptMessage,
                )
            : [];
          trace.transcript = msgs;
          if (typeof data.maxAttempts === "number") {
            maxAttempts = data.maxAttempts;
          }
          emit();
          break;
        }
        case "attempt-start": {
          if (typeof data.attempt === "number") {
            currentAttempt = data.attempt;
          }
          emit();
          break;
        }
        case "assistant-message": {
          const content = typeof data.content === "string" ? data.content : "";
          trace.transcript.push({ role: "assistant", content });
          trace.attempts = currentAttempt;
          const u = parseUsage({ usage: data.usage });
          if (u) {
            trace.usage = trace.usage
              ? {
                  promptTokens: trace.usage.promptTokens + u.promptTokens,
                  completionTokens:
                    trace.usage.completionTokens + u.completionTokens,
                  totalTokens: trace.usage.totalTokens + u.totalTokens,
                }
              : u;
          }
          emit();
          break;
        }
        case "correction": {
          const content = typeof data.content === "string" ? data.content : "";
          trace.transcript.push({ role: "user", content });
          emit();
          break;
        }
        case "done": {
          finalEvent = data as { result: { status: number; body: any } };
          break;
        }
      }
    }
  }

  if (!finalEvent) {
    return {
      ok: false,
      code: "unknown",
      message: "stream ended without done event",
      trace: trace.transcript.length > 0 ? trace : null,
    };
  }

  const { status, body } = finalEvent.result;
  // Prefer the server-supplied trace (it has the authoritative attempt
  // count) when present; fall back to our streamed copy otherwise.
  const serverTrace = parseTrace(body);
  const finalTrace =
    serverTrace ?? (trace.transcript.length > 0 ? trace : null);

  if (status >= 200 && status < 300 && typeof body?.code === "string") {
    return {
      ok: true,
      code: body.code as string,
      cached: body.cached === true,
      trace: finalTrace,
    };
  }

  const apiErr =
    typeof body?.error === "string" ? (body.error as string) : "unknown";
  const ec: GenerationErrorCode = CODE_MAP[apiErr] ?? "unknown";
  const detail =
    body?.detail ||
    body?.model_response_preview ||
    body?.error ||
    `HTTP ${status}`;
  return {
    ok: false,
    code: ec,
    message: String(detail),
    trace: finalTrace,
  };
}
