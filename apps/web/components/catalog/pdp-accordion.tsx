"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

export function PdpAccordionSection({
  id,
  eyebrow,
  title,
  summary,
  testId,
  children,
}: {
  readonly id: string;
  readonly eyebrow?: string;
  readonly title: string;
  readonly summary?: string;
  readonly testId?: string;
  readonly children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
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
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((current) => !current)}
            className="flex min-h-11 w-full items-center justify-between gap-4 text-left text-lg font-bold tracking-tight text-foreground outline-hidden transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring sm:text-xl lg:hidden"
          >
            <span>{title}</span>
            <ChevronDown
              aria-hidden="true"
              className={`size-5 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none ${
                open ? "rotate-180 text-primary" : ""
              }`}
            />
          </button>
          <span className="hidden text-xl font-bold tracking-tight text-foreground lg:block">
            {title}
          </span>
        </h2>
        {summary && !open ? (
          <p className="mt-0.5 truncate text-xs text-muted-foreground lg:hidden">{summary}</p>
        ) : null}
      </div>
      <div
        id={panelId}
        role="region"
        aria-labelledby={id}
        className={`${open ? "block" : "hidden"} border-t border-border/80 px-5 py-5 sm:px-6 lg:block`}
      >
        {children}
      </div>
    </div>
  );
}
