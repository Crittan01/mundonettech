"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

export function PdpAccordionList({
  children,
  testId = "pdp-accordions",
}: {
  readonly children: ReactNode;
  readonly testId?: string;
}) {
  return (
    <div data-testid={testId} className="divide-y divide-border border-y border-border">
      {children}
    </div>
  );
}

export function PdpAccordionSection({
  id,
  title,
  testId,
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly testId?: string;
  readonly children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <div data-testid={testId}>
      <h2 id={id}>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((current) => !current)}
          className="flex min-h-12 w-full items-center justify-between gap-4 py-3.5 text-left text-base font-semibold tracking-tight text-foreground outline-hidden transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
        >
          <span>{title}</span>
          <ChevronDown
            aria-hidden="true"
            className={`size-5 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none ${
              open ? "rotate-180 text-primary" : ""
            }`}
          />
        </button>
        <span className="hidden pt-6 pb-3 text-lg font-bold tracking-tight text-foreground lg:block">
          {title}
        </span>
      </h2>
      <div
        id={panelId}
        role="region"
        aria-labelledby={id}
        className={`${open ? "block" : "hidden"} pb-5 lg:block lg:pb-6`}
      >
        {children}
      </div>
    </div>
  );
}
