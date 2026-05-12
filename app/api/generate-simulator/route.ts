import { NextRequest } from "next/server";

import { streamGenerateSimulator } from "@/lib/route-handlers/generate-simulator";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function extractBearer(req: NextRequest): string | null {
  const h = req.headers.get("authorization") || req.headers.get("Authorization");
  if (!h) return null;
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
}

function sseLine(eventName: string, payload: unknown): string {
  return `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
}

/**
 * SSE endpoint. The route always returns HTTP 200 with a text/event-stream
 * body; the actual outcome lives in the final `done` event payload (which
 * carries the same shape the non-streaming handler historically returned).
 * This keeps the wire format uniform and lets the client read intermediate
 * `attempt-start` / `assistant-message` / `correction` events to drive the
 * live "Attempt N/5" UI.
 */
export async function POST(req: NextRequest) {
  const key = extractBearer(req);

  let body: { model?: unknown; force?: unknown; messages?: unknown };
  try {
    body = await req.json();
  } catch {
    return new Response(
      sseLine("done", {
        type: "done",
        result: { status: 400, body: { error: "invalid_body" } },
      }),
      {
        status: 200,
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
        },
      },
    );
  }

  const model = typeof body?.model === "string" ? body.model : null;
  const force = body?.force === true;

  // Optional continuation transcript for runtime-error corrections. We
  // accept only `system`/`user`/`assistant` roles and string content;
  // anything malformed is dropped silently rather than 400-ing the
  // whole request — the worst case degrades to a fresh generation.
  let messages: { role: "system" | "user" | "assistant"; content: string }[] | undefined;
  if (Array.isArray(body?.messages)) {
    const clean: { role: "system" | "user" | "assistant"; content: string }[] = [];
    for (const m of body.messages as unknown[]) {
      if (!m || typeof m !== "object") continue;
      const r = (m as { role?: unknown }).role;
      const c = (m as { content?: unknown }).content;
      if (
        (r === "system" || r === "user" || r === "assistant") &&
        typeof c === "string"
      ) {
        clean.push({ role: r, content: c });
      }
    }
    if (clean.length > 0) messages = clean;
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const ev of streamGenerateSimulator({
          key,
          model,
          force,
          messages,
        })) {
          controller.enqueue(encoder.encode(sseLine(ev.type, ev)));
        }
      } catch (e) {
        const detail = e instanceof Error ? e.message : String(e);
        controller.enqueue(
          encoder.encode(
            sseLine("done", {
              type: "done",
              result: { status: 500, body: { error: "stream_failed", detail } },
            }),
          ),
        );
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
