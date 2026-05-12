import { NextRequest, NextResponse } from "next/server";

import { runListModels } from "@/lib/route-handlers/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function extractBearer(req: NextRequest): string | null {
  const h = req.headers.get("authorization") || req.headers.get("Authorization");
  if (!h) return null;
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
}

export async function GET(req: NextRequest) {
  const key = extractBearer(req);
  const result = await runListModels(key);
  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}
