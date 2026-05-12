"use client";

import { Button, Chip, Input, Modal } from "@heroui/react";
import { useMemo, useState } from "react";

import type { ModelCatalogEntry, ModelEntry } from "@/lib/types";

export type ModelPickerProps = {
  catalog: ModelCatalogEntry[];
  catalogStatus: "idle" | "loading" | "ready" | "error";
  catalogError: string | null;
  selected: ModelEntry[];
  onAdd: (id: string, displayName: string) => void;
  onRemove: (id: string) => void;
  onRefresh: () => void;
  onRequireKey?: () => void;
  hasApiKey: boolean;
};

export function ModelPicker(props: ModelPickerProps) {
  const { selected, onRemove, catalogStatus, catalog } = props;

  const statusLabel =
    catalogStatus === "loading"
      ? "loading…"
      : catalogStatus === "error"
        ? "error"
        : `${catalog.length} available`;

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-separator bg-surface p-3">
      <div className="flex items-center justify-between">
        <h3 className="text-xs uppercase tracking-wider text-muted">
          Models {selected.length > 0 && `· ${selected.length}`}
        </h3>
        <span className="text-[10px] text-muted">{statusLabel}</span>
      </div>

      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {selected.map((m) => (
            <Chip
              key={m.id}
              className="cursor-pointer"
              size="sm"
              title="click to remove"
              variant="secondary"
              onClick={() => onRemove(m.id)}
            >
              {m.displayName} ×
            </Chip>
          ))}
        </div>
      )}

      <Modal>
        <Button size="sm" variant="primary">
          + Add models
        </Button>
        <Modal.Backdrop>
          <Modal.Container placement="center" size="lg">
            <Modal.Dialog>
              <Modal.Header>
                <Modal.Heading>Pick models</Modal.Heading>
                <Modal.CloseTrigger />
              </Modal.Header>
              <Modal.Body className="p-0">
                <ModelPickerList {...props} />
              </Modal.Body>
            </Modal.Dialog>
          </Modal.Container>
        </Modal.Backdrop>
      </Modal>
    </div>
  );
}

function ModelPickerList({
  catalog,
  catalogStatus,
  catalogError,
  selected,
  onAdd,
  onRemove,
  onRefresh,
  onRequireKey,
  hasApiKey,
}: ModelPickerProps) {
  const [query, setQuery] = useState("");
  const [activeProviders, setActiveProviders] = useState<Set<string>>(new Set());

  const providers = useMemo(() => {
    const s = new Set<string>();
    for (const m of catalog) s.add(m.provider);
    return Array.from(s).sort();
  }, [catalog]);

  const selectedIds = useMemo(
    () => new Set(selected.map((s) => s.id)),
    [selected],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = catalog.filter((m) => {
      if (activeProviders.size > 0 && !activeProviders.has(m.provider))
        return false;
      if (!q) return true;
      return (
        m.id.toLowerCase().includes(q) ||
        m.name.toLowerCase().includes(q) ||
        m.provider.toLowerCase().includes(q)
      );
    });
    list.sort((a, b) => a.id.localeCompare(b.id));
    return list.slice(0, 200);
  }, [catalog, query, activeProviders]);

  function toggleProvider(p: string) {
    setActiveProviders((prev) => {
      const next = new Set(prev);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });
  }

  function handleAdd(m: ModelCatalogEntry) {
    if (!hasApiKey) {
      onRequireKey?.();
      return;
    }
    if (selectedIds.has(m.id)) onRemove(m.id);
    else onAdd(m.id, m.name);
  }

  return (
    <div className="flex max-h-[70vh] flex-col gap-3 px-4 pb-4 pt-2">
      <div className="flex items-center gap-2">
        <Input
          aria-label="search models"
          className="flex-1 rounded-md border border-separator bg-background px-2 py-1.5 text-sm text-foreground focus:border-accent focus:outline-none"
          placeholder="search by name, slug, provider…"
          type="search"
          value={query}
          onChange={(e) => setQuery((e.target as HTMLInputElement).value)}
        />
        <Button size="sm" variant="tertiary" onPress={onRefresh}>
          Refresh
        </Button>
      </div>

      {catalogStatus === "error" && catalogError && (
        <div className="rounded-md border border-danger/40 bg-danger/10 p-2 text-[11px] text-danger">
          {catalogError}
        </div>
      )}

      {providers.length > 0 && (
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between text-[10px] uppercase tracking-wider text-muted">
            <span>
              Filter by provider
              {activeProviders.size > 0 && ` · ${activeProviders.size}`}
            </span>
            <span className="text-muted/70 group-open:rotate-90 transition-transform">
              ›
            </span>
          </summary>
          <div className="mt-2 flex flex-wrap gap-1">
            {providers.map((p) => {
              const active = activeProviders.has(p);
              return (
                <button
                  key={p}
                  className={`rounded-full border px-2 py-0.5 text-[10px] transition-colors ${
                    active
                      ? "border-accent bg-accent/15 text-accent"
                      : "border-separator bg-background text-muted hover:border-accent/50"
                  }`}
                  onClick={() => toggleProvider(p)}
                  type="button"
                >
                  {p}
                </button>
              );
            })}
            {activeProviders.size > 0 && (
              <button
                className="rounded-full px-2 py-0.5 text-[10px] text-muted underline hover:text-foreground"
                onClick={() => setActiveProviders(new Set())}
                type="button"
              >
                clear
              </button>
            )}
          </div>
        </details>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto rounded-md border border-separator/60">
        {filtered.length === 0 ? (
          <div className="px-3 py-10 text-center text-[12px] text-muted">
            {catalogStatus === "loading"
              ? "Loading catalog…"
              : catalogStatus === "error"
                ? "Failed to load. Try Refresh."
                : "No matches."}
          </div>
        ) : (
          <ul className="divide-y divide-separator/40">
            {filtered.map((m) => {
              const taken = selectedIds.has(m.id);
              return (
                <li
                  key={m.id}
                  className="flex items-center justify-between gap-2 px-3 py-1.5 hover:bg-background/40"
                >
                  <div className="min-w-0 flex-1">
                    <p
                      className="truncate text-xs font-medium text-foreground"
                      title={m.name}
                    >
                      {m.name}
                    </p>
                    <p
                      className="truncate font-mono text-[10px] text-muted"
                      title={m.id}
                    >
                      {m.id}
                      {m.contextLength
                        ? ` · ${(m.contextLength / 1000).toFixed(0)}k ctx`
                        : ""}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant={taken ? "tertiary" : "primary"}
                    onPress={() => handleAdd(m)}
                  >
                    {taken ? "Remove" : "Add"}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <p className="text-[10px] text-muted">
        Showing {filtered.length} of {catalog.length}. Selected models stay
        added when you close this dialog.
      </p>
    </div>
  );
}
