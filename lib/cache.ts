import { promises as fs } from "node:fs";
import path from "node:path";

import { type CacheEntry, slugify } from "./cache-shared";
import type { GenerationTrace } from "./types";

export { slugify };
export type { CacheEntry };

const CACHE_DIR = path.join(process.cwd(), "generated-simulators");

/**
 * One-line header we write at the top of every cache file so the inventory
 * endpoint can recover the original (case-preserved, slash-bearing) model
 * id from disk without consulting the OpenRouter catalog. The comment is
 * harmless to the worker's `new Function("return (" + code + ")")` eval.
 */
const HEADER_PREFIX = "// model: ";

function cachePath(modelId: string): string {
  return path.join(CACHE_DIR, slugify(modelId) + ".js");
}

function tracePath(modelId: string): string {
  return path.join(CACHE_DIR, slugify(modelId) + ".trace.json");
}

function tracePathFromSlug(slug: string): string {
  return path.join(CACHE_DIR, slug + ".trace.json");
}

/**
 * Sidecar transcript stored next to the cached `.js`. Lets the conversation
 * inspector work for cache-hit results, not just freshly generated ones.
 */
export interface CachedTrace {
  modelId: string;
  attempts: number;
  transcript: GenerationTrace["transcript"];
  usage: GenerationTrace["usage"];
  savedAt: number;
}

function isEnoent(e: unknown): boolean {
  return (
    typeof e === "object" &&
    e !== null &&
    (e as { code?: string }).code === "ENOENT"
  );
}

/**
 * Strip the `// model: <id>` header if present. Files written before the
 * header was introduced lack it; we just return them unchanged in that
 * case so they still evaluate inside the worker.
 */
function stripHeader(raw: string): string {
  if (!raw.startsWith(HEADER_PREFIX)) return raw;
  const nl = raw.indexOf("\n");
  if (nl === -1) return "";
  return raw.slice(nl + 1);
}

export async function readCache(modelId: string): Promise<string | null> {
  try {
    const raw = await fs.readFile(cachePath(modelId), "utf8");
    return stripHeader(raw);
  } catch (e: unknown) {
    if (isEnoent(e)) return null;
    throw e;
  }
}

export async function writeCache(modelId: string, code: string): Promise<void> {
  await fs.mkdir(CACHE_DIR, { recursive: true });
  const body = `${HEADER_PREFIX}${modelId}\n${code}`;
  await fs.writeFile(cachePath(modelId), body, "utf8");
}

export async function writeCacheTrace(
  modelId: string,
  trace: CachedTrace,
): Promise<void> {
  await fs.mkdir(CACHE_DIR, { recursive: true });
  await fs.writeFile(tracePath(modelId), JSON.stringify(trace), "utf8");
}

export async function readCacheTrace(
  modelId: string,
): Promise<CachedTrace | null> {
  try {
    const raw = await fs.readFile(tracePath(modelId), "utf8");
    const parsed = JSON.parse(raw) as CachedTrace;
    // Minimal shape check — a corrupt trace shouldn't break the cache hit.
    if (
      typeof parsed?.modelId === "string" &&
      Array.isArray(parsed?.transcript)
    ) {
      return parsed;
    }
    return null;
  } catch (e: unknown) {
    if (isEnoent(e)) return null;
    return null;
  }
}

export async function deleteCache(modelId: string): Promise<boolean> {
  // Best-effort: drop the sidecar trace too. We don't care if it's missing.
  await fs.unlink(tracePath(modelId)).catch(() => {});
  try {
    await fs.unlink(cachePath(modelId));
    return true;
  } catch (e: unknown) {
    if (isEnoent(e)) return false;
    throw e;
  }
}

/**
 * Delete by slug (the on-disk filename without `.js`). Used by the cache
 * inventory endpoint when the original modelId is unknown (headerless
 * legacy file). We validate the slug shape to keep the unlink path
 * confined to the cache directory — no traversal, no leading dots.
 */
export async function deleteCacheBySlug(slug: string): Promise<boolean> {
  if (!/^[a-z0-9-]+$/.test(slug)) return false;
  await fs.unlink(tracePathFromSlug(slug)).catch(() => {});
  try {
    await fs.unlink(path.join(CACHE_DIR, slug + ".js"));
    return true;
  } catch (e: unknown) {
    if (isEnoent(e)) return false;
    throw e;
  }
}

/**
 * Inventory of every cached simulator on disk, newest first by mtime.
 * Files we can't read are skipped silently — a corrupt cache should not
 * break the rest of the UI.
 */
export async function listCache(): Promise<CacheEntry[]> {
  let names: string[];
  try {
    names = await fs.readdir(CACHE_DIR);
  } catch (e: unknown) {
    if (isEnoent(e)) return [];
    throw e;
  }
  const out: CacheEntry[] = [];
  for (const name of names) {
    if (!name.endsWith(".js")) continue;
    const slug = name.slice(0, -3);
    const full = path.join(CACHE_DIR, name);
    try {
      const stat = await fs.stat(full);
      let modelId: string | null = null;
      // We only need the first line to recover the model id. The files are
      // small (≲ 100 KB) so a full read is fine and keeps the code simple.
      const raw = await fs.readFile(full, "utf8");
      if (raw.startsWith(HEADER_PREFIX)) {
        const nl = raw.indexOf("\n");
        if (nl !== -1) {
          modelId = raw.slice(HEADER_PREFIX.length, nl).trim() || null;
        }
      }
      out.push({ slug, modelId, sizeBytes: stat.size, mtimeMs: stat.mtimeMs });
    } catch {
      /* skip unreadable files */
    }
  }
  out.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return out;
}
