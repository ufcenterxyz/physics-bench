const BASE_URL = "https://openrouter.ai/api/v1";

const SITE_URL = process.env.OPENROUTER_SITE_URL || "http://localhost:3000";
const SITE_TITLE = "Physics Bench";

export class OpenRouterError extends Error {
  type: string;
  status: number;
  constructor(message: string, type: string, status: number) {
    super(message);
    this.name = "OpenRouterError";
    this.type = type;
    this.status = status;
  }
}

export class OpenRouterAuthError extends OpenRouterError {
  constructor(message: string) {
    super(message, "invalid_key", 401);
    this.name = "OpenRouterAuthError";
  }
}

export class OpenRouterRateLimitError extends OpenRouterError {
  retryAfter: number | null;
  constructor(message: string, retryAfter: number | null) {
    super(message, "rate_limited", 429);
    this.name = "OpenRouterRateLimitError";
    this.retryAfter = retryAfter;
  }
}

export class OpenRouterServerError extends OpenRouterError {
  constructor(message: string, status: number) {
    super(message, "upstream_error", status);
    this.name = "OpenRouterServerError";
  }
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

/**
 * One turn of the conversation we hand to OpenRouter. Mirrors the chat
 * completions message shape; we never send tool / function / image content
 * so this is a plain `{ role, content }` pair.
 */
export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface GenerateSimulatorRaw {
  content: string;
  usage: TokenUsage | null;
  /**
   * `"stop"` = model ended on its own. `"length"` = hit `max_tokens`.
   * Other providers occasionally return `null` / `"content_filter"` /
   * `"tool_calls"`; the route-handler caller treats anything other than
   * `"stop"` as not-fully-finished.
   */
  finishReason: string | null;
}

function commonHeaders(userKey: string | null): Record<string, string> {
  const h: Record<string, string> = {
    "HTTP-Referer": SITE_URL,
    "X-Title": SITE_TITLE,
  };
  if (userKey) h["Authorization"] = `Bearer ${userKey}`;
  return h;
}

async function throwForResponse(res: Response): Promise<never> {
  let bodyText = "";
  try {
    bodyText = await res.text();
  } catch {
    /* ignore */
  }
  const preview = bodyText.slice(0, 500);
  if (res.status === 401 || res.status === 403) {
    throw new OpenRouterAuthError(`OpenRouter auth failed: ${preview}`);
  }
  if (res.status === 429) {
    const retryHeader = res.headers.get("retry-after");
    const retryAfter = retryHeader ? Number(retryHeader) : null;
    throw new OpenRouterRateLimitError(
      `OpenRouter rate limited: ${preview}`,
      Number.isFinite(retryAfter as number) ? (retryAfter as number) : null,
    );
  }
  throw new OpenRouterServerError(
    `OpenRouter error ${res.status}: ${preview}`,
    res.status,
  );
}

export async function listModels(userKey: string | null): Promise<unknown> {
  const res = await fetch(`${BASE_URL}/models`, {
    method: "GET",
    headers: commonHeaders(userKey),
  });
  if (!res.ok) await throwForResponse(res);
  return res.json();
}

/**
 * Output ceiling for simulator generation. A complete double-pendulum
 * simulator with `createSimulator(params)` + RK4 integrator + energy
 * accounting + comments comfortably fits in ~6–10k completion tokens; we
 * leave headroom for models that include their own reasoning prelude.
 * Most current frontier models (Claude Opus 4.x, GPT-5.5, DeepSeek V4 Pro)
 * accept ≥16k output tokens; OpenRouter clamps to the model's own ceiling
 * for the rest, so over-asking is safe.
 */
const SIMULATOR_MAX_TOKENS = 16000;

/**
 * Single round-trip to OpenRouter's chat completions endpoint. Takes the
 * full message history (so the caller can append corrective user messages
 * for retries) and returns the assistant response, usage, and finish reason.
 *
 * Does NOT throw on `finish_reason: "length"` — the route-handler loop
 * inspects it and decides whether to retry with a corrective user message.
 * Truly transport-level errors (HTTP non-2xx) DO throw via
 * `OpenRouterAuthError` / `OpenRouterRateLimitError` / `OpenRouterServerError`.
 */
export async function generateSimulatorCode(
  userKey: string,
  modelId: string,
  messages: ChatMessage[],
): Promise<GenerateSimulatorRaw> {
  const res = await fetch(`${BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      ...commonHeaders(userKey),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: modelId,
      messages,
      temperature: 0.2,
      max_tokens: SIMULATOR_MAX_TOKENS,
    }),
  });

  if (!res.ok) await throwForResponse(res);

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string }; finish_reason?: string }>;
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      total_tokens?: number;
    };
  };

  const usage: TokenUsage | null = data.usage
    ? {
        promptTokens: data.usage.prompt_tokens ?? 0,
        completionTokens: data.usage.completion_tokens ?? 0,
        totalTokens:
          data.usage.total_tokens ??
          (data.usage.prompt_tokens ?? 0) + (data.usage.completion_tokens ?? 0),
      }
    : null;

  const choice = data?.choices?.[0];
  const content = choice?.message?.content;
  const finishReason = choice?.finish_reason ?? null;

  if (typeof content !== "string" || content.length === 0) {
    throw new OpenRouterServerError(
      "OpenRouter returned empty completion content",
      502,
    );
  }

  return { content, usage, finishReason };
}

/** Exposed for callers that need to surface the per-call cap to the UI. */
export function getSimulatorMaxTokens(): number {
  return SIMULATOR_MAX_TOKENS;
}
