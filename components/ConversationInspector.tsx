"use client";

import { Button, Modal } from "@heroui/react";
import { type ComponentPropsWithoutRef } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import type { GenerationTrace, TranscriptMessage } from "@/lib/types";

function fmtTokens(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "—";
  if (n < 1000) return String(n);
  if (n < 10_000) return (n / 1000).toFixed(1) + "k";
  return Math.round(n / 1000) + "k";
}

const ROLE_STYLE: Record<TranscriptMessage["role"], string> = {
  system: "bg-info/15 text-info border-info/30",
  user: "bg-warning/15 text-warning border-warning/30",
  assistant: "bg-success/15 text-success border-success/30",
};

const ROLE_LABEL: Record<TranscriptMessage["role"], string> = {
  system: "system",
  user: "user",
  assistant: "assistant",
};

export interface ConversationInspectorProps {
  modelLabel: string;
  trace: GenerationTrace;
  trigger: React.ReactNode;
}

/**
 * Modal that lays out the full prompt/response transcript for one model.
 * Renders message content as Markdown so headings, lists, bold, inline
 * code and fenced blocks look the way the model emitted them. Long
 * messages have a per-block "show full" toggle to release the height cap.
 */
export function ConversationInspector({
  modelLabel,
  trace,
  trigger,
}: ConversationInspectorProps) {
  const totalChars = trace.transcript.reduce(
    (sum, m) => sum + m.content.length,
    0,
  );

  return (
    <Modal>
      {trigger}
      <Modal.Backdrop>
        <Modal.Container placement="center" size="lg">
          <Modal.Dialog className="max-w-5xl!">
            <Modal.Header>
              <Modal.Heading className="truncate">
                Conversation · {modelLabel}
              </Modal.Heading>
              <Modal.CloseTrigger />
            </Modal.Header>
            <Modal.Body className="space-y-3">
              <ConversationMeta trace={trace} totalChars={totalChars} />
              <div className="space-y-3">
                {trace.transcript.map((msg, i) => (
                  <MessageBlock key={i} msg={msg} index={i} />
                ))}
                {trace.transcript.length === 0 && (
                  <p className="text-center text-xs text-muted">
                    No transcript recorded (cached response).
                  </p>
                )}
              </div>
            </Modal.Body>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}

function ConversationMeta({
  trace,
  totalChars,
}: {
  trace: GenerationTrace;
  totalChars: number;
}) {
  const u = trace.usage;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-separator bg-surface px-3 py-2 font-mono text-[11px] text-muted">
      <span>
        <span className="text-foreground">{trace.attempts}</span>{" "}
        attempt{trace.attempts === 1 ? "" : "s"}
      </span>
      <span>·</span>
      <span>
        <span className="text-foreground">{trace.transcript.length}</span>{" "}
        messages
      </span>
      {u && (
        <>
          <span>·</span>
          <span>
            prompt <span className="text-foreground">{fmtTokens(u.promptTokens)}</span>
          </span>
          <span>·</span>
          <span>
            completion <span className="text-foreground">{fmtTokens(u.completionTokens)}</span>
          </span>
          <span>·</span>
          <span>
            total <span className="text-foreground">{fmtTokens(u.totalTokens)}</span>
          </span>
        </>
      )}
      <span>·</span>
      <span>
        <span className="text-foreground">{fmtTokens(totalChars)}</span> chars
      </span>
    </div>
  );
}

/**
 * Custom React Markdown renderers — tuned for terse, inspector-friendly
 * formatting that matches the surrounding modal chrome (small type, no
 * default prose margins).
 *
 * The `code` element handles both inline code (`x`) and fenced blocks.
 * react-markdown v10 dropped the `inline` prop, so we infer block-vs-inline
 * from the className: fenced blocks come through as `language-xxx`.
 */
const MARKDOWN_COMPONENTS: Components = {
  // The jsx-a11y heading-has-content / anchor-has-content rules can't see that
  // `children` is supplied by react-markdown via {...p}; the renderers below
  // intentionally do not declare `children` themselves.
  /* eslint-disable jsx-a11y/heading-has-content, jsx-a11y/anchor-has-content */
  h1: ({ node: _n, ...p }) => (
    <h1 className="mt-3 mb-1 text-sm font-bold text-foreground" {...p} />
  ),
  h2: ({ node: _n, ...p }) => (
    <h2 className="mt-3 mb-1 text-sm font-bold text-foreground" {...p} />
  ),
  h3: ({ node: _n, ...p }) => (
    <h3 className="mt-2 mb-1 text-xs font-bold text-foreground" {...p} />
  ),
  h4: ({ node: _n, ...p }) => (
    <h4 className="mt-2 mb-1 text-xs font-semibold text-foreground" {...p} />
  ),
  p: ({ node: _n, ...p }) => <p className="my-1.5 leading-relaxed" {...p} />,
  ul: ({ node: _n, ...p }) => (
    <ul className="my-1.5 ml-5 list-disc space-y-0.5" {...p} />
  ),
  ol: ({ node: _n, ...p }) => (
    <ol className="my-1.5 ml-5 list-decimal space-y-0.5" {...p} />
  ),
  li: ({ node: _n, ...p }) => <li className="leading-relaxed" {...p} />,
  strong: ({ node: _n, ...p }) => (
    <strong className="font-bold text-foreground" {...p} />
  ),
  em: ({ node: _n, ...p }) => <em className="italic" {...p} />,
  blockquote: ({ node: _n, ...p }) => (
    <blockquote
      className="my-2 border-l-2 border-separator pl-3 text-muted"
      {...p}
    />
  ),
  hr: ({ node: _n, ...p }) => <hr className="my-3 border-separator" {...p} />,
  a: ({ node: _n, ...p }) => (
    <a
      className="text-accent underline"
      rel="noopener noreferrer"
      target="_blank"
      {...p}
    />
  ),
  pre: ({ node: _n, ...p }) => (
    <pre
      className="my-2 overflow-auto rounded-md border border-separator bg-background p-2.5 font-mono text-[11px] leading-relaxed"
      {...p}
    />
  ),
  code: ({ node: _n, className, children, ...rest }: ComponentPropsWithoutRef<"code"> & { node?: unknown }) => {
    const isBlock = typeof className === "string" && className.includes("language-");
    if (isBlock) {
      return (
        <code className={className} {...rest}>
          {children}
        </code>
      );
    }
    return (
      <code
        className="rounded bg-black/30 px-1 py-0.5 font-mono text-[10px] text-accent"
        {...rest}
      >
        {children}
      </code>
    );
  },
  table: ({ node: _n, ...p }) => (
    <div className="my-2 overflow-auto">
      <table className="min-w-full border-collapse text-[11px]" {...p} />
    </div>
  ),
  th: ({ node: _n, ...p }) => (
    <th
      className="border border-separator px-2 py-1 text-left font-semibold"
      {...p}
    />
  ),
  td: ({ node: _n, ...p }) => (
    <td className="border border-separator px-2 py-1" {...p} />
  ),
};

function MessageBlock({ msg, index }: { msg: TranscriptMessage; index: number }) {
  // Show each message in full — the surrounding Modal.Body scrolls
  // vertically, and `pre` blocks keep their own horizontal scroll for
  // long lines, but the message body itself doesn't truncate.
  return (
    <div className="rounded-md border border-separator bg-surface">
      <div className="flex items-center justify-between gap-2 border-b border-separator px-3 py-1.5">
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${ROLE_STYLE[msg.role]}`}
          >
            {ROLE_LABEL[msg.role]}
          </span>
          <span className="font-mono text-[10px] text-muted">
            #{index + 1} · {fmtTokens(msg.content.length)} chars
          </span>
        </div>
        <button
          type="button"
          onClick={() => copyToClipboard(msg.content)}
          className="font-mono text-[10px] text-muted transition-colors hover:text-foreground"
        >
          copy
        </button>
      </div>
      <div className="px-3 py-2 text-[12px] text-foreground">
        <ReactMarkdown
          components={MARKDOWN_COMPONENTS}
          remarkPlugins={[remarkGfm]}
        >
          {msg.content}
        </ReactMarkdown>
      </div>
    </div>
  );
}

function copyToClipboard(text: string): void {
  if (typeof navigator === "undefined" || !navigator.clipboard) return;
  void navigator.clipboard.writeText(text).catch(() => {
    /* best-effort; clipboard can be blocked in some embed contexts */
  });
}

/**
 * Compact "view conversation" trigger button — wraps the children in the
 * minimal styling used in the panel header. Exposed so callers can place
 * the trigger and let the Modal know what to mount.
 */
export function ConversationTrigger({
  attempts,
}: {
  attempts: number;
}): React.ReactElement {
  return (
    <Button
      size="sm"
      variant="tertiary"
      aria-label={`View conversation · ${attempts} attempt${attempts === 1 ? "" : "s"}`}
    >
      <span className="font-mono text-[10px]">
        {attempts}× · view conversation
      </span>
    </Button>
  );
}
