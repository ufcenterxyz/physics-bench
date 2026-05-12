/**
 * Cache-related primitives safe to import from the client. The disk-bound
 * cache module (`lib/cache.ts`) re-exports both pieces from here so server
 * code can keep its single import point.
 */

export function slugify(modelId: string): string {
  // "anthropic/claude-opus-4" → "anthropic--claude-opus-4"
  // Allows a-z, 0-9, -. All other runs are collapsed to "--".
  return modelId.toLowerCase().replace(/[^a-z0-9-]+/g, "--");
}

export interface CacheEntry {
  slug: string;
  /** Original model id parsed from the file header, or null for legacy files. */
  modelId: string | null;
  sizeBytes: number;
  mtimeMs: number;
}
