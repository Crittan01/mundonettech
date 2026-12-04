"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

export function PdpAccordionSection({
  id,
  eyebrow,
  title,
  summary,
  defaultOpen = false,
  testId,
  children,
}: {
  readonly id: string;
  readonly eyebrow?: string;
  readonly title: string;
  readonly summary?: string;
  readonly defaultOpen?: boolean;
  readonly testId?: string;
  readonly children?: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const buttonId = useId();
  const panelId = useId();

  return (
    <div
      data-testid={testId}
      className="mnt-store-surface overflow-hidden rounded-[22px] border border-border/80"
    >
      <div className="px-5 py-4 sm:px-6">
        {eyebrow ? (
          <p className="text-[11px] font-semibold tracking-widest text-primary uppercase">
            {eyebrow}
          </p>
        ) : null}
        <h2 id={id} className="mt-0.5">
          <button
            id={buttonId}
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((current) => !current)}
            className="flex min-h-11 w-full items-center justify-between gap-4 text-left text-lg font-bold tracking-tight text-foreground outline-hidden transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring sm:text-xl"
          >
            <span>{title}</span>
            <ChevronDown
              aria-hidden="true"
              className={`size-5 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none ${
                open ? "rotate-180 text-primary" : ""
              }`}
            />
          </button>
        </h2>
        {summary && !open ? (
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{summary}</p>
        ) : null}
      </div>
      <div
        id={panelId}
        role="region"
        aria-labelledby={buttonId}
        hidden={!open}
        className="border-t border-border/80 px-5 py-5 sm:px-6"
      >
        {children}
      </div>
    </div>
  );
}
