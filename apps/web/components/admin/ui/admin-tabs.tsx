"use client";

import Link from "next/link";
import { useId, useRef, useState, type ReactNode } from "react";

export interface AdminTabItem {
  readonly id: string;
  readonly label: string;
  readonly badge?: ReactNode;
  readonly content: ReactNode;
}

export interface AdminLinkTabItem {
  readonly href: string;
  readonly label: string;
  readonly active?: boolean | undefined;
  readonly badge?: ReactNode;
}

export function AdminTabs({
  ariaLabel,
  tabs,
  defaultTabId,
  activeTabId,
  onTabChange,
}: {
  readonly ariaLabel: string;
  readonly tabs: readonly AdminTabItem[];
  readonly defaultTabId?: string | undefined;
  readonly activeTabId?: string | undefined;
  readonly onTabChange?: ((tabId: string) => void) | undefined;
}) {
  const baseId = useId();
  const [uncontrolledId, setUncontrolledId] = useState(() => defaultTabId ?? tabs[0]?.id ?? "");
  const selectedId = activeTabId ?? uncontrolledId;
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeTab = tabs.find((tab) => tab.id === selectedId) ?? tabs[0];

  function selectTab(tabId: string) {
    if (activeTabId === undefined) {
      setUncontrolledId(tabId);
    }
    onTabChange?.(tabId);
  }

  function focusAndSelect(index: number) {
    const target = tabs[index];
    if (!target) return;
    selectTab(target.id);
    buttonRefs.current[index]?.focus();
  }

  return (
    <div className="space-y-5">
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="inline-flex max-w-full flex-wrap gap-1 rounded-2xl border border-border/80 bg-secondary/85 p-1.5 shadow-2xs"
      >
        {tabs.map((tab, index) => {
          const active = activeTab?.id === tab.id;
          return (
            <button
              key={tab.id}
              ref={(element) => {
                buttonRefs.current[index] = element;
              }}
              id={`${baseId}-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`${baseId}-panel-${tab.id}`}
              tabIndex={active ? 0 : -1}
              onClick={() => selectTab(tab.id)}
              onKeyDown={(event) => {
                if (tabs.length === 0) return;
                if (event.key === "ArrowRight") {
                  event.preventDefault();
                  focusAndSelect((index + 1) % tabs.length);
                } else if (event.key === "ArrowLeft") {
                  event.preventDefault();
                  focusAndSelect((index - 1 + tabs.length) % tabs.length);
                } else if (event.key === "Home") {
                  event.preventDefault();
                  focusAndSelect(0);
                } else if (event.key === "End") {
                  event.preventDefault();
                  focusAndSelect(tabs.length - 1);
                }
              }}
              className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2 text-sm outline-hidden transition-[color,background-color,box-shadow,scale] duration-150 focus-visible:ring-2 focus-visible:ring-ring motion-safe:active:scale-[0.98] sm:min-h-10 sm:rounded-full ${
                active
                  ? "bg-card font-semibold text-foreground shadow-sm ring-1 ring-border/80"
                  : "font-medium text-muted-foreground hover-fine:bg-card/65 hover-fine:text-foreground"
              }`}
            >
              <span>{tab.label}</span>
              {tab.badge}
            </button>
          );
        })}
      </div>

      {tabs.map((tab) => {
        const active = activeTab?.id === tab.id;
        return (
          <div
            key={tab.id}
            id={`${baseId}-panel-${tab.id}`}
            role="tabpanel"
            aria-labelledby={`${baseId}-tab-${tab.id}`}
            hidden={!active}
          >
            {tab.content}
          </div>
        );
      })}
    </div>
  );
}

export function AdminLinkTabs({
  ariaLabel,
  items,
}: {
  readonly ariaLabel: string;
  readonly items: readonly AdminLinkTabItem[];
}) {
  return (
    <nav
      aria-label={ariaLabel}
      className="inline-flex max-w-full flex-wrap gap-1 rounded-2xl border border-border/80 bg-secondary/85 p-1.5 shadow-2xs sm:rounded-full"
    >
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          prefetch={false}
          aria-current={item.active ? "page" : undefined}
          className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2 text-sm outline-hidden transition-all duration-150 focus-visible:ring-2 focus-visible:ring-ring sm:min-h-10 sm:rounded-full ${
            item.active
              ? "bg-card font-semibold text-foreground shadow-sm ring-1 ring-border/80"
              : "font-medium text-muted-foreground hover-fine:bg-card/70 hover-fine:text-foreground"
          }`}
        >
          <span>{item.label}</span>
          {item.badge}
        </Link>
      ))}
    </nav>
  );
}
