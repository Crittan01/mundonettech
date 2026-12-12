"use client";

import Link from "next/link";
import { useId, useRef, useState, type ReactNode } from "react";

import { useHydrated } from "@/lib/use-hydrated";

export interface AdminTabItem {
  readonly id: string;
  readonly label: string;
  readonly badge?: ReactNode;
  readonly badgeAriaHidden?: boolean | undefined;
  readonly badgeTestId?: string | undefined;
  readonly content: ReactNode;
}

export interface AdminLinkTabItem {
  readonly href: string;
  readonly label: string;
  readonly active?: boolean | undefined;
  readonly badge?: ReactNode;
  readonly badgeAriaHidden?: boolean | undefined;
  readonly badgeTestId?: string | undefined;
}

function renderTabBadge(
  badge: ReactNode,
  active: boolean,
  options?: { readonly ariaHidden?: boolean | undefined; readonly testId?: string | undefined },
) {
  if (badge === undefined || badge === null || badge === false) return null;
  if (typeof badge === "number" || typeof badge === "string") {
    return (
      <span
        aria-hidden={options?.ariaHidden ? "true" : undefined}
        data-testid={options?.testId}
        className={`rounded-full px-1.5 py-0.5 font-mono text-[11px] leading-none font-semibold tabular-nums ${
          active ? "bg-card text-primary" : "bg-secondary text-secondary-foreground"
        }`}
      >
        {badge}
      </span>
    );
  }
  return badge;
}

export function AdminTabs({
  ariaLabel,
  tabs,
  defaultTabId,
  activeTabId,
  onTabChange,
  sticky = true,
}: {
  readonly ariaLabel: string;
  readonly tabs: readonly AdminTabItem[];
  readonly defaultTabId?: string | undefined;
  readonly activeTabId?: string | undefined;
  readonly onTabChange?: ((tabId: string) => void) | undefined;
  readonly sticky?: boolean | undefined;
}) {
  const baseId = useId();
  const hydrated = useHydrated();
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
    const button = buttonRefs.current[index];
    if (button) {
      button.disabled = false;
      button.focus();
    }
  }

  return (
    <div className="space-y-5">
      <div
        className={
          sticky
            ? "lg:sticky lg:top-14 lg:z-10 lg:-mx-1 lg:bg-studio-canvas/95 lg:px-1 lg:py-1 lg:backdrop-blur-xs"
            : undefined
        }
      >
        <div
          role="tablist"
          aria-label={ariaLabel}
          data-hydrated={hydrated ? "true" : "false"}
          className="mnt-tabs-scroll flex items-center gap-1 overflow-x-auto rounded-xl border border-border/80 bg-card p-1.5 shadow-2xs"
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
                disabled={!hydrated && !active}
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
                className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-sm whitespace-nowrap outline-hidden focus-visible:ring-2 focus-visible:ring-ring ${
                  active
                    ? "bg-primary font-semibold text-primary-foreground shadow-2xs"
                    : "font-medium text-muted-foreground hover-fine:bg-secondary hover-fine:text-foreground"
                }`}
              >
                <span>{tab.label}</span>
                {renderTabBadge(tab.badge, active, {
                  ariaHidden: tab.badgeAriaHidden,
                  testId: tab.badgeTestId,
                })}
              </button>
            );
          })}
        </div>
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
  sticky = false,
}: {
  readonly ariaLabel: string;
  readonly items: readonly AdminLinkTabItem[];
  readonly sticky?: boolean | undefined;
}) {
  return (
    <div
      className={
        sticky
          ? "lg:sticky lg:top-14 lg:z-10 lg:-mx-1 lg:bg-studio-canvas/95 lg:px-1 lg:py-1 lg:backdrop-blur-xs"
          : undefined
      }
    >
      <nav
        aria-label={ariaLabel}
        className="mnt-tabs-scroll flex items-center gap-1 overflow-x-auto rounded-xl border border-border/80 bg-card p-1.5 shadow-2xs"
      >
        {items.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            prefetch={false}
            aria-current={item.active ? "page" : undefined}
            className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-sm whitespace-nowrap outline-hidden focus-visible:ring-2 focus-visible:ring-ring ${
              item.active
                ? "bg-primary font-semibold text-primary-foreground shadow-2xs"
                : "font-medium text-muted-foreground hover-fine:bg-secondary hover-fine:text-foreground"
            }`}
          >
            <span>{item.label}</span>
            {renderTabBadge(item.badge, Boolean(item.active), {
              ariaHidden: item.badgeAriaHidden,
              testId: item.badgeTestId,
            })}
          </Link>
        ))}
      </nav>
    </div>
  );
}
