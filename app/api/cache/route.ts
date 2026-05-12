import { NextRequest, NextResponse } from "next/server";

import { deleteCacheBySlug, listCache } from "@/lib/cache";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const entries = await listCache();
    return NextResponse.json({ entries });
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    return NextResponse.json(
      { error: "list_failed", detail },
      { status: 500 },
    );
  }
}

export async function DELETE(req: NextRequest) {
  const slug = req.nextUrl.searchParams.get("slug");
  if (!slug) {
    return NextResponse.json({ error: "missing_slug" }, { status: 400 });
  }
  try {
    const removed = await deleteCacheBySlug(slug);
    return NextResponse.json({ ok: removed });
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    return NextResponse.json(
      { error: "delete_failed", detail },
      { status: 500 },
    );
  }
}
