import { Fragment } from "react";
import { cn } from "@/lib/utils";

/**
 * Minimal, safe Markdown for finding text (remediation, impact).
 * Supports **bold**, `inline code`, ``` fenced code ```, and numbered or
 * dashed lists, including the inline "1. ... 2. ..." form scanners emit.
 * Builds React elements only: no HTML is ever injected.
 */

const INLINE = /(\*\*[^*]+\*\*|`[^`]+`)/g;

function renderInline(text: string, keyBase: string) {
  return text.split(INLINE).map((part, i) => {
    const key = `${keyBase}-${i}`;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={key} className="font-semibold text-[var(--text-strong)]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={key}
          className="rounded bg-[var(--surface-sunken)] px-1 py-0.5 font-mono text-[0.92em] text-[var(--text-strong)]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <Fragment key={key}>{part}</Fragment>;
  });
}

type Block =
  | { kind: "p"; text: string }
  | { kind: "list"; items: { marker: string; text: string }[] }
  | { kind: "code"; text: string };

const NUMBERED_ITEM = /(?:^|\s)(\d{1,2})\.\s+(?=\S)/g;

function parseText(segment: string): Block[] {
  const blocks: Block[] = [];
  const paragraphs = segment.split(/\n\s*\n/);

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;

    const lines = trimmed.split("\n");
    if (lines.every((l) => /^\s*[-*]\s+/.test(l))) {
      blocks.push({
        kind: "list",
        items: lines.map((l) => ({ marker: "•", text: l.replace(/^\s*[-*]\s+/, "") })),
      });
      continue;
    }

    // Numbered items, either one per line or run together on one line.
    const flat = trimmed.replace(/\s*\n\s*/g, " ");
    const matches = [...flat.matchAll(NUMBERED_ITEM)];
    if (matches.length >= 2 && matches[0][1] === "1") {
      const intro = flat.slice(0, matches[0].index).trim();
      if (intro) blocks.push({ kind: "p", text: intro });
      const items = matches.map((m, i) => {
        const start = (m.index ?? 0) + m[0].length;
        const end = i + 1 < matches.length ? matches[i + 1].index : flat.length;
        return { marker: `${m[1]}.`, text: flat.slice(start, end).trim() };
      });
      blocks.push({ kind: "list", items });
      continue;
    }

    blocks.push({ kind: "p", text: flat });
  }
  return blocks;
}

function parse(source: string): Block[] {
  const blocks: Block[] = [];
  const fence = /```[a-zA-Z0-9_-]*\s*([\s\S]*?)```/g;
  let last = 0;
  for (const m of source.matchAll(fence)) {
    blocks.push(...parseText(source.slice(last, m.index)));
    blocks.push({ kind: "code", text: m[1].trim() });
    last = (m.index ?? 0) + m[0].length;
  }
  blocks.push(...parseText(source.slice(last)));
  return blocks;
}

export function MarkdownText({
  text,
  className,
}: {
  text: string | null | undefined;
  className?: string;
}) {
  if (!text) return null;
  const blocks = parse(text);

  return (
    <div className={cn("space-y-2.5", className)}>
      {blocks.map((b, i) => {
        if (b.kind === "code") {
          return (
            <pre
              key={i}
              className="overflow-x-auto rounded-md bg-[#0b1220] px-3.5 py-3 font-mono text-[12px] leading-relaxed text-[#d6e0f5]"
            >
              {b.text}
            </pre>
          );
        }
        if (b.kind === "list") {
          return (
            <ol key={i} className="space-y-1.5">
              {b.items.map((item, j) => (
                <li key={j} className="flex gap-2">
                  <span className="shrink-0 font-mono text-[0.92em] text-[var(--subtle)] tabular-nums">
                    {item.marker}
                  </span>
                  <span>{renderInline(item.text, `${i}-${j}`)}</span>
                </li>
              ))}
            </ol>
          );
        }
        return <p key={i}>{renderInline(b.text, String(i))}</p>;
      })}
    </div>
  );
}
