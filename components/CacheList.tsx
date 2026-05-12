"use client";

import { Button, Modal } from "@heroui/react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { useConfirm } from "@/components/ConfirmDialog";
import { slugify, type CacheEntry } from "@/lib/cache-shared";
import type { ModelCatalogEntry, ModelEntry } from "@/lib/types";

export interface CacheListProps {
  reloadTicket: number;
  catalog: ModelCatalogEntry[];
  selected: ModelEntry[];
  onAdd: (modelId: string, displayName: string) => void;
}

function fmtSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function fmtRelative(mtimeMs: number, nowMs: number): string {
  const diff = nowMs - mtimeMs;
  if (diff < 0) return "just now";
  const s = Math.round(diff / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  const d = Math.round(h / 24);
  return `${d}d ago`;
}

/**
 * Trigger button + modal listing every model whose simulator we have on
 * disk. The modal is the entry point for re-adding cached models to the
 * grid, clearing individual caches, or clearing all of them at once.
 *
 * The list auto-refreshes whenever the orchestrator bumps
 * `reloadTicket` — that happens after every generation completes, so a
 * fresh "Add" or "Re-run" surfaces here without manual intervention.
 */
export function CacheList({
  reloadTicket,
  catalog,
  selected,
  onAdd,
}: CacheListProps) {
  const [entries, setEntries] = useState<CacheEntry[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const confirm = useConfirm();

  const refresh = useCallback(async () => {
    setStatus("loading");
    setError(null);
    try {
      const res = await fetch("/api/cache");
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const msg =
          (body && typeof body.error === "string" && body.error) ||
          `HTTP ${res.status}`;
        setError(msg);
        setStatus("error");
        return;
      }
      const list = Array.isArray(body?.entries) ? (body.entries as CacheEntry[]) : [];
      setEntries(list);
      setStatus("ready");
      setNow(Date.now());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh, reloadTicket]);

  // Tick relative timestamps every 30s so they don't drift visually.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  // Index catalog by slug to recover (modelId, displayName) for legacy
  // headerless cache files.
  const slugToCatalog = useMemo(() => {
    const m = new Map<string, ModelCatalogEntry>();
    for (const c of catalog) m.set(slugify(c.id), c);
    return m;
  }, [catalog]);

  const selectedIds = useMemo(
    () => new Set(selected.map((s) => s.id)),
    [selected],
  );

  const handleDelete = useCallback(
    async (slug: string, label: string) => {
      const ok = await confirm({
        title: `Delete cached simulator for "${label}"?`,
        message:
          "The sidecar transcript will also be removed. The next add for this model will regenerate from scratch.",
        confirmLabel: "Delete",
        danger: true,
      });
      if (!ok) return;
      setBusy(true);
      try {
        await fetch(`/api/cache?slug=${encodeURIComponent(slug)}`, {
          method: "DELETE",
        });
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        await refresh();
        setBusy(false);
      }
    },
    [confirm, refresh],
  );

  const handleClearAll = useCallback(async () => {
    if (entries.length === 0) return;
    const ok = await confirm({
      title: `Delete all ${entries.length} cached simulators?`,
      message:
        "Every .js and .trace.json under generated-simulators/ will be removed. This cannot be undone.",
      confirmLabel: "Delete all",
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await Promise.all(
        entries.map((e) =>
          fetch(`/api/cache?slug=${encodeURIComponent(e.slug)}`, {
            method: "DELETE",
          }).catch(() => null),
        ),
      );
    } finally {
      await refresh();
      setBusy(false);
    }
  }, [confirm, entries, refresh]);

  return (
    <Modal>
      <div className="flex flex-col gap-1 rounded-lg border border-separator bg-surface p-3">
        <h3 className="text-xs uppercase tracking-wider text-muted">Cache</h3>
        <Modal.Trigger>
          <Button size="sm" variant="tertiary">
            <span className="font-mono text-[11px]">
              View cached · {entries.length}
            </span>
          </Button>
        </Modal.Trigger>
        {status === "error" && error && (
          <p className="mt-1 truncate text-[10px] text-danger" title={error}>
            {error}
          </p>
        )}
      </div>

      <Modal.Backdrop>
        <Modal.Container placement="center" size="lg">
          <Modal.Dialog className="max-w-3xl!">
            <Modal.Header>
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <Modal.Heading className="truncate">
                  Cached simulators · {entries.length}
                </Modal.Heading>
                <button
                  type="button"
                  onClick={() => void refresh()}
                  className="font-mono text-[10px] text-muted transition-colors hover:text-foreground"
                  disabled={busy}
                >
                  {status === "loading" ? "loading…" : "refresh"}
                </button>
              </div>
              <Button
                aria-label="Delete every cache file"
                size="sm"
                variant="tertiary"
                onPress={() => void handleClearAll()}
                isDisabled={busy || entries.length === 0}
              >
                Clear all
              </Button>
              <Modal.CloseTrigger />
            </Modal.Header>
            <Modal.Body className="space-y-2">
              {error && (
                <p className="rounded-md border border-danger/30 bg-danger/10 px-2 py-1 text-[11px] text-danger">
                  {error}
                </p>
              )}

              {status === "ready" && entries.length === 0 && (
                <p className="py-8 text-center text-xs text-muted">
                  No cached simulators yet. Add a model from the picker to
                  populate this list.
                </p>
              )}

              <ul className="flex flex-col gap-1.5">
                {entries.map((e) => {
                  const catalogHit = e.modelId
                    ? (slugToCatalog.get(slugify(e.modelId)) ?? null)
                    : (slugToCatalog.get(e.slug) ?? null);
                  const modelId = e.modelId ?? catalogHit?.id ?? null;
                  const displayName =
                    catalogHit?.name ?? modelId ?? e.slug;
                  const alreadyOnGrid = modelId
                    ? selectedIds.has(modelId)
                    : false;

                  return (
                    <li
                      key={e.slug}
                      className="flex items-center gap-3 rounded-md border border-separator/60 bg-background/40 px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p
                          className="truncate text-sm font-medium text-foreground"
                          title={displayName}
                        >
                          {displayName}
                        </p>
                        <p
                          className="truncate font-mono text-[10px] text-muted"
                          title={modelId ?? e.slug}
                        >
                          {modelId ? (
                            <>
                              {modelId} · {fmtSize(e.sizeBytes)} ·{" "}
                              {fmtRelative(e.mtimeMs, now)}
                            </>
                          ) : (
                            <>
                              <span className="text-warning">unknown</span>{" "}
                              {e.slug} · {fmtSize(e.sizeBytes)} ·{" "}
                              {fmtRelative(e.mtimeMs, now)}
                            </>
                          )}
                        </p>
                      </div>
                      {modelId && !alreadyOnGrid && (
                        <Button
                          aria-label={`Add ${displayName} to comparison`}
                          size="sm"
                          variant="tertiary"
                          onPress={() => onAdd(modelId, displayName)}
                          isDisabled={busy}
                        >
                          Add
                        </Button>
                      )}
                      {modelId && alreadyOnGrid && (
                        <span className="font-mono text-[10px] text-muted">
                          on grid
                        </span>
                      )}
                      <Button
                        aria-label={`Delete cached simulator for ${displayName}`}
                        size="sm"
                        variant="tertiary"
                        onPress={() => void handleDelete(e.slug, displayName)}
                        isDisabled={busy}
                      >
                        Delete
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </Modal.Body>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}
