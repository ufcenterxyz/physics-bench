"use client";

import { Button, Input } from "@heroui/react";
import { useEffect, useState } from "react";

export type KeyInputProps = {
  apiKey: string;
  onChange: (key: string) => void;
  onSaved?: () => void;
};

function maskKey(k: string): string {
  if (k.length <= 10) return "••••";
  return k.slice(0, 6) + "…" + k.slice(-4);
}

export function KeyInput({ apiKey, onChange, onSaved }: KeyInputProps) {
  const [draft, setDraft] = useState(apiKey);
  const [show, setShow] = useState(false);
  const [editing, setEditing] = useState(false);

  // Mirror external resets (e.g. localStorage rehydrate on mount).
  useEffect(() => {
    setDraft(apiKey);
  }, [apiKey]);

  const isDirty = draft !== apiKey;
  const collapsed = !!apiKey && !editing;

  if (collapsed) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-separator bg-surface px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex h-1.5 w-1.5 shrink-0 rounded-full bg-success" />
          <span className="text-xs text-muted">API key</span>
          <span className="truncate font-mono text-[11px] text-foreground">
            {maskKey(apiKey)}
          </span>
        </div>
        <Button size="sm" variant="tertiary" onPress={() => setEditing(true)}>
          Edit
        </Button>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-separator bg-surface p-3">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-xs uppercase tracking-wider text-muted">
          OpenRouter API key
        </h3>
        <a
          className="text-[10px] text-accent underline"
          href="https://openrouter.ai/keys"
          rel="noreferrer noopener"
          target="_blank"
        >
          get a key
        </a>
      </div>
      <div className="flex items-center gap-1.5">
        <Input
          aria-label="OpenRouter API key"
          className="flex-1 rounded-md border border-separator bg-background px-2 py-1.5 font-mono text-sm text-foreground focus:border-accent focus:outline-none"
          placeholder="sk-or-…"
          type={show ? "text" : "password"}
          value={draft}
          onChange={(e) => setDraft((e.target as HTMLInputElement).value)}
        />
        <Button size="sm" variant="tertiary" onPress={() => setShow((v) => !v)}>
          {show ? "Hide" : "Show"}
        </Button>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <p className="text-[10px] text-muted">
          Stored in localStorage. Sent via in-app proxy.
        </p>
        <div className="flex items-center gap-1.5">
          {apiKey && (
            <Button
              size="sm"
              variant="tertiary"
              onPress={() => {
                setDraft(apiKey);
                setEditing(false);
              }}
            >
              Cancel
            </Button>
          )}
          <Button
            isDisabled={!apiKey && !draft}
            size="sm"
            variant="tertiary"
            onPress={() => {
              setDraft("");
              onChange("");
              setEditing(false);
            }}
          >
            Clear
          </Button>
          <Button
            isDisabled={!isDirty}
            size="sm"
            variant="primary"
            onPress={() => {
              onChange(draft.trim());
              onSaved?.();
              setEditing(false);
            }}
          >
            Save
          </Button>
        </div>
      </div>
    </div>
  );
}
