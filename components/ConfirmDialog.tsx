"use client";

import { Button, Modal, useOverlayState } from "@heroui/react";
import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from "react";

export interface ConfirmOptions {
  title: string;
  /** Optional body. Rendered with `whitespace-pre-line` so `\n` becomes a line break. */
  message?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Render the confirm button in destructive (red) styling. */
  danger?: boolean;
}

type ConfirmFn = (opts: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn | null>(null);

/**
 * Promise-based confirmation hook. Call `await confirm({ title, ... })`
 * and the user's choice resolves to `true` (confirm) or `false` (cancel,
 * backdrop click, or Esc).
 *
 * Requires `<ConfirmProvider>` somewhere up the tree — typically the
 * top-level `Providers` component.
 */
export function useConfirm(): ConfirmFn {
  const fn = useContext(ConfirmContext);
  if (!fn) {
    throw new Error("useConfirm must be used within <ConfirmProvider>");
  }
  return fn;
}

interface PendingState {
  opts: ConfirmOptions;
  resolve: (v: boolean) => void;
}

/**
 * Single global confirmation dialog backed by HeroUI's `Modal` so it sits
 * inside react-aria's overlay stack — this is what lets it work when
 * opened on top of another HeroUI Modal (e.g. the cache list). A custom
 * portal at body level does not work in that case: react-aria's
 * MutationObserver flags new body children as `inert`, blocking clicks.
 *
 * Only one prompt can be open at a time; a fresh `confirm()` call while
 * another is pending resolves the earlier one to `false` so async chains
 * don't deadlock.
 */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<PendingState | null>(null);
  // Latest pending in a ref so onOpenChange can read it without forcing
  // useOverlayState to re-bind on every state change.
  const pendingRef = useRef<PendingState | null>(null);
  pendingRef.current = pending;

  const resolveAndClear = useCallback((value: boolean) => {
    const p = pendingRef.current;
    if (!p) return;
    pendingRef.current = null;
    setPending(null);
    p.resolve(value);
  }, []);

  // Drives the Modal. When pending exists we want isOpen=true; flipping
  // it back to false via Esc / backdrop click resolves with `false`.
  const state = useOverlayState({
    isOpen: pending !== null,
    onOpenChange: (open) => {
      if (!open) resolveAndClear(false);
    },
  });

  const confirm = useCallback<ConfirmFn>(
    (opts) =>
      new Promise<boolean>((resolve) => {
        // Resolve any already-open prompt as cancel so chains don't deadlock.
        if (pendingRef.current) {
          pendingRef.current.resolve(false);
        }
        const next: PendingState = { opts, resolve };
        pendingRef.current = next;
        setPending(next);
      }),
    [],
  );

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Modal state={state}>
        <Modal.Backdrop>
          <Modal.Container placement="center" size="sm">
            <Modal.Dialog>
              {pending && (
                <>
                  <Modal.Header>
                    <Modal.Heading className="text-sm">
                      {pending.opts.title}
                    </Modal.Heading>
                  </Modal.Header>
                  {pending.opts.message != null && (
                    <Modal.Body>
                      <div className="whitespace-pre-line text-xs text-muted">
                        {pending.opts.message}
                      </div>
                    </Modal.Body>
                  )}
                  <Modal.Footer>
                    <Button
                      size="sm"
                      variant="tertiary"
                      onPress={() => resolveAndClear(false)}
                    >
                      {pending.opts.cancelLabel ?? "Cancel"}
                    </Button>
                    <Button
                      size="sm"
                      variant={pending.opts.danger ? "danger" : "primary"}
                      onPress={() => resolveAndClear(true)}
                    >
                      {pending.opts.confirmLabel ?? "Confirm"}
                    </Button>
                  </Modal.Footer>
                </>
              )}
            </Modal.Dialog>
          </Modal.Container>
        </Modal.Backdrop>
      </Modal>
    </ConfirmContext.Provider>
  );
}
