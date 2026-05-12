import {
  listModels,
  OpenRouterAuthError,
  OpenRouterRateLimitError,
  OpenRouterServerError,
} from "../openrouter.ts";

export interface ListModelsResult {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}

export async function runListModels(
  key: string | null,
): Promise<ListModelsResult> {
  try {
    const data = await listModels(key);
    return {
      status: 200,
      body: data,
      headers: { "Cache-Control": "private, max-age=300" },
    };
  } catch (e: unknown) {
    if (e instanceof OpenRouterAuthError) {
      return { status: 401, body: { error: "invalid_key" } };
    }
    if (e instanceof OpenRouterRateLimitError) {
      return {
        status: 429,
        body: { error: "rate_limited", retry_after: e.retryAfter },
      };
    }
    if (e instanceof OpenRouterServerError) {
      return {
        status: 502,
        body: { error: "upstream_error", detail: e.message },
      };
    }
    const detail = e instanceof Error ? e.message : String(e);
    return { status: 502, body: { error: "upstream_error", detail } };
  }
}
