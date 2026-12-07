"use client";

import type { AdminRoleValue } from "@mundonettech/core";
import {
  Bell,
  ChevronDown,
  ExternalLink,
  HelpCircle,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
} from "lucide-react";
import Link, { useLinkStatus } from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { AdminHelpDrawer } from "@/components/admin/admin-help-drawer";
import {
  getAdminNavMetadata,
  isAdminNavItemActive,
  normalizeAdminSearch,
  resolveActiveAdminNavGroupId,
  resolveAdminBreadcrumb,
  splitAdminNavigation,
  type AdminNavItem,
} from "@/components/admin/admin-nav-groups";
import { AdminGroupIcon, AdminModuleIcon } from "@/components/admin/admin-nav-icons";
import { lockDocumentScroll } from "@/components/admin/ui/scroll-lock";
import { BrandMark, BrandWordmark } from "@/components/brand/brand-mark";
import { useHydrated } from "@/lib/use-hydrated";

interface AdminShellClientProps {
  readonly items: readonly AdminNavItem[];
  readonly role: AdminRoleValue;
  readonly maskedEmail: string;
  readonly roleLabel: string;
  readonly ring: number;
  readonly unreadNotificationsCount?: number;
  readonly unreadReleaseNotesCount?: number;
  readonly signOutSlot: ReactNode;
  readonly children: ReactNode;
}

interface PaletteEntry {
  readonly id: string;
  readonly href: string;
  readonly label: string;
  readonly groupTitle: string;
  readonly description: string;
  readonly searchText: string;
  readonly external?: boolean;
}

interface FloatingTooltipState {
  readonly label: string;
  readonly detail?: string | undefined;
  readonly top: number;
  readonly left: number;
}

const focusableSelector =
  'a[href]:not([tabindex="-1"]), button:not([disabled]):not([tabindex="-1"]), input:not([disabled]):not([tabindex="-1"]), select:not([disabled]):not([tabindex="-1"]), textarea:not([disabled]):not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])';

const SIDEBAR_STORAGE_KEY = "mnt-admin-sidebar-collapsed";
const sidebarListeners = new Set<() => void>();
let inMemorySidebarCollapsed: boolean | null = null;

function readSidebarCollapsedSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const stored = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (stored === "1") return true;
    if (stored === "0") return false;
  } catch {
    if (inMemorySidebarCollapsed !== null) return inMemorySidebarCollapsed;
  }
  return inMemorySidebarCollapsed ?? false;
}

function getSidebarCollapsedServerSnapshot(): boolean {
  return false;
}

function subscribeSidebarCollapsed(callback: () => void): () => void {
  sidebarListeners.add(callback);
  function handleStorage(event: StorageEvent) {
    if (event.key === SIDEBAR_STORAGE_KEY) {
      inMemorySidebarCollapsed = event.newValue === "1";
      callback();
    }
  }
  if (typeof window !== "undefined") {
    window.addEventListener("storage", handleStorage);
  }
  return () => {
    sidebarListeners.delete(callback);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", handleStorage);
    }
  };
}

function writeSidebarCollapsed(nextCollapsed: boolean): void {
  inMemorySidebarCollapsed = nextCollapsed;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, nextCollapsed ? "1" : "0");
    } catch {
      // Storage unavailable (private mode or quota) — rely on in-memory reactive state.
    }
  }
  for (const listener of sidebarListeners) {
    listener();
  }
}

function SidebarLinkPendingIndicator() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return (
    <Loader2
      className="size-3.5 shrink-0 animate-spin text-brand-cyan motion-reduce:animate-none"
      aria-label="Cargando sección"
    />
  );
}

function SidebarNavLink({
  item,
  active,
  badgeCount,
  badgeTestId,
  collapsed = false,
  pinned = false,
  onNavigate,
  onTooltipShow,
  onTooltipHide,
}: {
  readonly item: AdminNavItem;
  readonly active: boolean;
  readonly badgeCount: number;
  readonly badgeTestId?: string | undefined;
  readonly collapsed?: boolean;
  readonly pinned?: boolean;
  readonly onNavigate?: (() => void) | undefined;
  readonly onTooltipShow?:
    ((target: HTMLElement, label: string, detail?: string) => void) | undefined;
  readonly onTooltipHide?: (() => void) | undefined;
}) {
  const showTip = (element: HTMLElement) => {
    if (!collapsed || !onTooltipShow) return;
    onTooltipShow(
      element,
      item.label,
      badgeCount > 0 ? `${badgeCount > 99 ? "99+" : badgeCount} pendientes` : undefined,
    );
  };

  return (
    <Link
      href={item.href}
      prefetch={false}
      aria-current={active ? "page" : undefined}
      aria-label={
        collapsed
          ? badgeCount > 0
            ? `${item.label} (${badgeCount} pendientes)`
            : item.label
          : undefined
      }
      {...(onNavigate ? { onClick: onNavigate } : {})}
      onMouseEnter={(event) => showTip(event.currentTarget)}
      onMouseLeave={onTooltipHide}
      onFocus={(event) => showTip(event.currentTarget)}
      onBlur={onTooltipHide}
      className={`group relative flex min-h-10 items-center rounded-xl text-sm font-medium outline-hidden transition-[background-color,color,box-shadow,transform,scale] duration-150 focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-studio-frame motion-safe:active:scale-[0.985] ${
        collapsed ? "justify-center px-0 py-2" : "justify-between gap-2 px-3 py-2"
      } ${
        active
          ? "mnt-obsidian-nav-active font-semibold text-brand-surface-foreground"
          : "text-brand-surface-muted hover:bg-studio-frame-elevated/85 hover:text-brand-surface-foreground"
      }`}
    >
      {active ? (
        <span
          aria-hidden="true"
          className="mnt-obsidian-nav-bar absolute inset-y-1.5 left-0 w-[3px] rounded-r-full bg-brand-cyan"
        />
      ) : null}
      <span className={`flex min-w-0 items-center ${collapsed ? "justify-center" : "gap-2.5"}`}>
        <AdminModuleIcon
          href={item.href}
          className={`${pinned || collapsed ? "size-[17px]" : "size-[15px]"} shrink-0 transition-[color,transform,translate] duration-150 ${
            active
              ? "text-brand-cyan"
              : "text-brand-surface-muted group-hover:text-brand-cyan motion-safe:group-hover:scale-105"
          }`}
        />
        {!collapsed ? (
          <span className="truncate transition-transform duration-150 motion-safe:group-hover:translate-x-0.5">
            {item.label}
          </span>
        ) : (
          <span className="sr-only">{item.label}</span>
        )}
      </span>
      {collapsed ? (
        badgeCount > 0 ? (
          <span
            data-testid={badgeTestId}
            className="absolute top-1.5 right-2 size-2 rounded-full bg-brand-cyan ring-2 ring-studio-frame"
          >
            <span aria-hidden="true" className="sr-only">
              {badgeCount > 99 ? "99+" : badgeCount}
            </span>
            <span className="sr-only"> ({badgeCount} pendientes)</span>
          </span>
        ) : null
      ) : (
        <span className="flex shrink-0 items-center gap-1.5">
          <SidebarLinkPendingIndicator />
          {badgeCount > 0 ? (
            <span
              data-testid={badgeTestId}
              className="rounded-full bg-brand-cyan px-1.5 py-0.5 font-mono text-[10px] font-bold text-brand-cyan-foreground tabular-nums shadow-2xs"
            >
              <span aria-hidden="true">{badgeCount > 99 ? "99+" : badgeCount}</span>
              <span className="sr-only"> ({badgeCount} pendientes)</span>
            </span>
          ) : null}
          {active ? (
            <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-brand-cyan" />
          ) : null}
        </span>
      )}
    </Link>
  );
}

function SidebarNavList({
  items,
  pathname,
  unreadNotificationsCount = 0,
  unreadReleaseNotesCount = 0,
  collapsed = false,
  onExpandWithGroup,
  onNavigate,
  onTooltipShow,
  onTooltipHide,
}: {
  readonly items: readonly AdminNavItem[];
  readonly pathname: string | null;
  readonly unreadNotificationsCount?: number;
  readonly unreadReleaseNotesCount?: number;
  readonly collapsed?: boolean;
  readonly onExpandWithGroup?: ((groupId: string) => void) | undefined;
  readonly onNavigate?: (() => void) | undefined;
  readonly onTooltipShow?:
    ((target: HTMLElement, label: string, detail?: string) => void) | undefined;
  readonly onTooltipHide?: (() => void) | undefined;
}) {
  const { pinned, groups } = useMemo(() => splitAdminNavigation(items), [items]);
  const allHrefs = useMemo(
    () => [
      ...pinned.map((item) => item.href),
      ...groups.flatMap((group) => group.items.map((item) => item.href)),
    ],
    [pinned, groups],
  );
  const activeGroupId = useMemo(
    () => resolveActiveAdminNavGroupId(pathname, items),
    [pathname, items],
  );
  const [manualSelection, setManualSelection] = useState<{
    readonly routeKey: string | null;
    readonly groupId: string | null;
  } | null>(null);
  const accordionIdPrefix = useId();

  const openGroupId =
    manualSelection && manualSelection.routeKey === pathname
      ? manualSelection.groupId
      : activeGroupId;

  function toggleGroup(groupId: string) {
    if (collapsed && onExpandWithGroup) {
      setManualSelection({
        routeKey: pathname,
        groupId,
      });
      onExpandWithGroup(groupId);
      onTooltipHide?.();
      return;
    }
    setManualSelection({
      routeKey: pathname,
      groupId: openGroupId === groupId ? null : groupId,
    });
  }

  return (
    <div className={`space-y-4 py-4 ${collapsed ? "px-2.5" : "px-3"}`}>
      {pinned.length > 0 ? (
        <ul className="space-y-1">
          {pinned.map((item) => {
            const active = pathname ? isAdminNavItemActive(pathname, item.href, allHrefs) : false;
            const badgeCount = item.href === "/admin/notificaciones" ? unreadNotificationsCount : 0;
            const badgeTestId =
              item.href === "/admin/notificaciones" ? "admin-nav-unread-notifications" : undefined;
            return (
              <li key={item.href}>
                <SidebarNavLink
                  item={item}
                  active={active}
                  badgeCount={badgeCount}
                  badgeTestId={badgeTestId}
                  collapsed={collapsed}
                  pinned
                  onNavigate={onNavigate}
                  onTooltipShow={onTooltipShow}
                  onTooltipHide={onTooltipHide}
                />
              </li>
            );
          })}
        </ul>
      ) : null}

      {pinned.length > 0 && groups.length > 0 ? (
        <div className="border-t border-studio-frame-border/80" role="separator" />
      ) : null}

      {groups.length > 0 ? (
        <div className="space-y-1.5">
          {groups.map((group) => {
            const isOpen = !collapsed && openGroupId === group.id;
            const hasActiveChild = activeGroupId === group.id;
            const panelId = `${accordionIdPrefix}-group-${group.id}`;
            const groupBadgeCount = group.items.reduce(
              (sum, item) => sum + (item.href === "/admin/ayuda" ? unreadReleaseNotesCount : 0),
              0,
            );
            const showGroupTooltip = (element: HTMLElement) => {
              if (!collapsed || !onTooltipShow) return;
              onTooltipShow(
                element,
                group.title,
                `${group.items.length} ${group.items.length === 1 ? "módulo" : "módulos"}`,
              );
            };

            return (
              <div key={group.id} className="space-y-1">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  aria-label={
                    collapsed
                      ? groupBadgeCount > 0
                        ? `${group.title} (${groupBadgeCount} pendientes) — expandir grupo`
                        : `${group.title} — expandir grupo`
                      : undefined
                  }
                  data-testid={`admin-nav-group-${group.id}`}
                  onClick={() => toggleGroup(group.id)}
                  onMouseEnter={(event) => showGroupTooltip(event.currentTarget)}
                  onMouseLeave={onTooltipHide}
                  onFocus={(event) => showGroupTooltip(event.currentTarget)}
                  onBlur={onTooltipHide}
                  className={`group relative flex min-h-10 w-full items-center rounded-xl text-left text-xs font-semibold tracking-wide outline-hidden transition-[background-color,color,box-shadow,transform,scale] duration-150 focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-studio-frame motion-safe:active:scale-[0.985] ${
                    collapsed ? "justify-center px-0 py-2" : "justify-between gap-2 px-3 py-2"
                  } ${
                    isOpen || hasActiveChild
                      ? "bg-studio-frame-elevated text-brand-surface-foreground shadow-2xs ring-1 ring-studio-frame-border/75"
                      : "text-brand-surface-muted hover:bg-studio-frame-elevated/70 hover:text-brand-surface-foreground"
                  }`}
                >
                  {collapsed && hasActiveChild ? (
                    <span
                      aria-hidden="true"
                      className="mnt-obsidian-nav-bar absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-brand-cyan"
                    />
                  ) : null}
                  <span
                    className={`flex min-w-0 items-center ${collapsed ? "justify-center" : "gap-2.5"}`}
                  >
                    <AdminGroupIcon
                      groupId={group.id}
                      className={`${collapsed ? "size-[17px]" : "size-4"} shrink-0 transition-[color,transform] duration-150 ${
                        isOpen || hasActiveChild
                          ? "text-brand-cyan"
                          : "text-brand-cyan/75 group-hover:text-brand-cyan motion-safe:group-hover:scale-105"
                      }`}
                    />
                    {!collapsed ? (
                      <span className="truncate transition-transform duration-150 motion-safe:group-hover:translate-x-0.5">
                        {group.title}
                      </span>
                    ) : null}
                  </span>
                  {collapsed ? (
                    groupBadgeCount > 0 ? (
                      <span
                        data-testid={`admin-nav-group-badge-${group.id}`}
                        className="absolute top-1.5 right-2 size-2 rounded-full bg-brand-cyan ring-2 ring-studio-frame"
                      >
                        <span aria-hidden="true" className="sr-only">
                          {groupBadgeCount > 99 ? "99+" : groupBadgeCount}
                        </span>
                        <span className="sr-only"> ({groupBadgeCount} pendientes)</span>
                      </span>
                    ) : null
                  ) : (
                    <span className="flex shrink-0 items-center gap-1.5">
                      {!isOpen && groupBadgeCount > 0 ? (
                        <span
                          data-testid={`admin-nav-group-badge-${group.id}`}
                          className="rounded-full bg-brand-cyan px-1.5 py-0.5 font-mono text-[10px] font-bold text-brand-cyan-foreground tabular-nums"
                        >
                          <span aria-hidden="true">
                            {groupBadgeCount > 99 ? "99+" : groupBadgeCount}
                          </span>
                          <span className="sr-only"> ({groupBadgeCount} pendientes)</span>
                        </span>
                      ) : null}
                      <ChevronDown
                        className={`size-3.5 shrink-0 text-brand-surface-muted transition-transform duration-200 ${
                          isOpen
                            ? "rotate-180 text-brand-cyan"
                            : "group-hover:text-brand-surface-foreground"
                        }`}
                        strokeWidth={2}
                        aria-hidden="true"
                      />
                    </span>
                  )}
                </button>
                <div
                  id={panelId}
                  data-open={isOpen ? "true" : "false"}
                  aria-hidden={!isOpen}
                  inert={!isOpen || undefined}
                  className={`mnt-accordion-grid ${isOpen ? "visible" : "pointer-events-none invisible"}`}
                >
                  <div className="min-h-0 overflow-hidden">
                    <ul className="ml-3.5 space-y-0.5 border-l border-studio-frame-border/80 py-0.5 pl-2.5">
                      {group.items.map((item) => {
                        const active = pathname
                          ? isAdminNavItemActive(pathname, item.href, allHrefs)
                          : false;
                        const badgeCount =
                          item.href === "/admin/ayuda" ? unreadReleaseNotesCount : 0;
                        const badgeTestId =
                          item.href === "/admin/ayuda" ? "admin-nav-unread-releases" : undefined;
                        return (
                          <li key={item.href}>
                            <SidebarNavLink
                              item={item}
                              active={active}
                              badgeCount={badgeCount}
                              badgeTestId={badgeTestId}
                              onNavigate={onNavigate}
                            />
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function ActiveSidebarNavList({
  items,
  unreadNotificationsCount = 0,
  unreadReleaseNotesCount = 0,
  collapsed = false,
  onExpandWithGroup,
  onNavigate,
  onTooltipShow,
  onTooltipHide,
}: {
  readonly items: readonly AdminNavItem[];
  readonly unreadNotificationsCount?: number;
  readonly unreadReleaseNotesCount?: number;
  readonly collapsed?: boolean;
  readonly onExpandWithGroup?: ((groupId: string) => void) | undefined;
  readonly onNavigate?: () => void;
  readonly onTooltipShow?:
    ((target: HTMLElement, label: string, detail?: string) => void) | undefined;
  readonly onTooltipHide?: (() => void) | undefined;
}) {
  const pathname = usePathname() ?? "/admin";
  return (
    <SidebarNavList
      items={items}
      pathname={pathname}
      unreadNotificationsCount={unreadNotificationsCount}
      unreadReleaseNotesCount={unreadReleaseNotesCount}
      collapsed={collapsed}
      onExpandWithGroup={onExpandWithGroup}
      onTooltipShow={onTooltipShow}
      onTooltipHide={onTooltipHide}
      {...(onNavigate ? { onNavigate } : {})}
    />
  );
}

function DesktopBreadcrumbView({
  items,
  pathname,
}: {
  readonly items: readonly AdminNavItem[];
  readonly pathname: string | null;
}) {
  const breadcrumb = useMemo(() => resolveAdminBreadcrumb(pathname, items), [pathname, items]);
  return (
    <nav aria-label="Ruta actual administrativa" className="hidden min-w-0 lg:block">
      <ol className="flex min-w-0 items-center gap-1.5 text-sm">
        <li className="shrink-0 whitespace-nowrap">
          <Link
            href="/admin"
            prefetch={false}
            className="rounded-sm font-medium text-muted-foreground outline-hidden transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            Administración
          </Link>
        </li>
        {breadcrumb.groupTitle ? (
          <>
            <li aria-hidden="true" className="hidden text-muted-foreground/70 xl:list-item">
              /
            </li>
            <li className="hidden min-w-0 truncate text-muted-foreground xl:list-item">
              {breadcrumb.groupTitle}
            </li>
          </>
        ) : null}
        <li aria-hidden="true" className="text-muted-foreground/70">
          /
        </li>
        <li className="min-w-0 truncate">
          {breadcrumb.subLabel && breadcrumb.itemHref ? (
            <Link
              href={breadcrumb.itemHref}
              prefetch={false}
              className="rounded-sm font-medium text-muted-foreground outline-hidden transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              {breadcrumb.itemLabel}
            </Link>
          ) : (
            <span aria-current="page" className="font-semibold text-foreground">
              {breadcrumb.itemLabel}
            </span>
          )}
        </li>
        {breadcrumb.subLabel ? (
          <>
            <li aria-hidden="true" className="text-muted-foreground/70">
              /
            </li>
            <li className="min-w-0 truncate">
              <span aria-current="page" className="font-semibold text-foreground">
                {breadcrumb.subLabel}
              </span>
            </li>
          </>
        ) : null}
      </ol>
    </nav>
  );
}

function ActiveDesktopBreadcrumb({ items }: { readonly items: readonly AdminNavItem[] }) {
  const pathname = usePathname() ?? "/admin";
  return <DesktopBreadcrumbView items={items} pathname={pathname} />;
}

function MobileSectionStripView({
  items,
  pathname,
  roleLabel,
}: {
  readonly items: readonly AdminNavItem[];
  readonly pathname: string | null;
  readonly roleLabel: string;
}) {
  const breadcrumb = useMemo(() => resolveAdminBreadcrumb(pathname, items), [pathname, items]);
  return (
    <div className="flex h-8 items-center justify-between gap-2 border-t border-border/70 bg-secondary/55 px-4 text-xs text-muted-foreground lg:hidden">
      <span className="truncate">
        {breadcrumb.groupTitle ? `${breadcrumb.groupTitle} · ` : null}
        <strong className="text-foreground">{breadcrumb.itemLabel}</strong>
      </span>
      <span className="shrink-0 font-mono text-[11px]">{roleLabel}</span>
    </div>
  );
}

function ActiveMobileSectionStrip({
  items,
  roleLabel,
}: {
  readonly items: readonly AdminNavItem[];
  readonly roleLabel: string;
}) {
  const pathname = usePathname() ?? "/admin";
  return <MobileSectionStripView items={items} pathname={pathname} roleLabel={roleLabel} />;
}

function RouteChangeCloser({ onRouteChange }: { readonly onRouteChange: () => void }) {
  const pathname = usePathname() ?? "/admin";
  const previousRef = useRef(pathname);

  useEffect(() => {
    if (previousRef.current !== pathname) {
      previousRef.current = pathname;
      onRouteChange();
    }
  }, [pathname, onRouteChange]);

  return null;
}

function AdminCommandPaletteContent({
  onClose,
  items,
  roleLabel,
  ring,
}: {
  readonly onClose: () => void;
  readonly items: readonly AdminNavItem[];
  readonly roleLabel: string;
  readonly ring: number;
}) {
  const router = useRouter();
  const pathname = usePathname() ?? "/admin";
  const hydrated = useHydrated();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const listboxId = useId();

  const expandedItems = useMemo(() => {
    const { pinned, groups } = splitAdminNavigation(items);
    return [...pinned, ...groups.flatMap((group) => group.items)];
  }, [items]);
  const allHrefs = useMemo(() => expandedItems.map((item) => item.href), [expandedItems]);
  const entries = useMemo<readonly PaletteEntry[]>(() => {
    const navEntries: PaletteEntry[] = expandedItems.map((item) => {
      const meta = getAdminNavMetadata(item.href);
      return {
        id: item.href,
        href: item.href,
        label: item.label,
        groupTitle: meta.groupTitle,
        description: meta.description,
        searchText: normalizeAdminSearch(
          `${item.label} ${meta.groupTitle} ${meta.description} ${meta.keywords.join(" ")} ${item.href}`,
        ),
      };
    });
    navEntries.push({
      id: "storefront-home",
      href: "/",
      label: "Abrir tienda pública",
      groupTitle: "Acceso rápido",
      description: "Ver la tienda pública en una nueva pestaña.",
      searchText: normalizeAdminSearch("tienda publica inicio ver tienda catalogo"),
      external: true,
    });
    return navEntries;
  }, [expandedItems]);

  const filtered = useMemo(() => {
    const tokens = normalizeAdminSearch(query).split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return entries;
    return entries.filter((entry) => tokens.every((token) => entry.searchText.includes(token)));
  }, [entries, query]);

  const clampedIndex = filtered.length > 0 ? Math.min(activeIndex, filtered.length - 1) : 0;
  const activeOptionId = filtered.length > 0 ? `${listboxId}-opt-${clampedIndex}` : undefined;

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (!activeOptionId) return;
    const activeElement = document.getElementById(activeOptionId);
    activeElement?.scrollIntoView({ block: "nearest" });
  }, [activeOptionId]);

  function handleDialogKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab") return;
    const focusables = dialogRef.current?.querySelectorAll<HTMLElement>(focusableSelector);
    if (!focusables || focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (!first || !last) return;
    if (event.shiftKey) {
      if (
        document.activeElement === first ||
        !dialogRef.current?.contains(document.activeElement)
      ) {
        event.preventDefault();
        last.focus();
      }
    } else if (
      document.activeElement === last ||
      !dialogRef.current?.contains(document.activeElement)
    ) {
      event.preventDefault();
      first.focus();
    }
  }

  function executeEntry(entry: PaletteEntry) {
    setQuery("");
    setActiveIndex(0);
    onClose();
    if (entry.external) {
      window.open(entry.href, "_blank", "noopener,noreferrer");
      return;
    }
    router.push(entry.href);
  }

  if (!hydrated || typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-16 sm:pt-24">
      <div
        aria-hidden="true"
        onMouseDown={onClose}
        className="mnt-backdrop-in fixed inset-0 bg-studio-frame/75 backdrop-blur-sm"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={handleDialogKeyDown}
        className="mnt-palette-in relative z-10 w-full max-w-xl overflow-hidden rounded-3xl border border-studio-frame-border bg-studio-frame text-brand-surface-foreground shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-studio-frame-border/90 px-5 py-3.5 transition-shadow focus-within:ring-2 focus-within:ring-brand-cyan focus-within:ring-inset">
          <Search
            className="size-4 shrink-0 text-brand-cyan"
            strokeWidth={2.2}
            aria-hidden="true"
          />
          <h2 id={titleId} className="sr-only">
            Paleta rápida de módulos administrativos
          </h2>
          <input
            ref={inputRef}
            type="search"
            role="combobox"
            aria-expanded={filtered.length > 0}
            aria-autocomplete="list"
            aria-controls={filtered.length > 0 ? listboxId : undefined}
            aria-activedescendant={activeOptionId}
            aria-label="Buscar módulo administrativo"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" && filtered.length > 0) {
                event.preventDefault();
                setActiveIndex((clampedIndex + 1) % filtered.length);
              } else if (event.key === "ArrowUp" && filtered.length > 0) {
                event.preventDefault();
                setActiveIndex((clampedIndex - 1 + filtered.length) % filtered.length);
              } else if (event.key === "Enter" && filtered[clampedIndex]) {
                event.preventDefault();
                executeEntry(filtered[clampedIndex]);
              }
            }}
            placeholder="Ir a un módulo (ej. pedidos, inventario, finanzas, seguridad)…"
            className="w-full rounded-lg bg-transparent text-base text-brand-surface-foreground outline-hidden placeholder:text-brand-surface-muted sm:text-sm"
          />
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-8 items-center rounded-full border border-studio-frame-border bg-studio-frame-elevated px-3 text-xs font-semibold text-brand-surface-foreground outline-hidden transition-colors hover:border-brand-cyan hover:text-brand-cyan focus-visible:ring-2 focus-visible:ring-brand-cyan"
          >
            Cerrar
          </button>
        </div>
        {filtered.length === 0 ? (
          <p
            role="status"
            aria-live="polite"
            className="px-5 py-10 text-center text-sm text-brand-surface-muted"
          >
            No hay módulos autorizados que coincidan con «{query}».
          </p>
        ) : (
          <div
            id={listboxId}
            role="listbox"
            aria-label="Módulos autorizados"
            className="max-h-80 overflow-y-auto p-2.5"
          >
            {filtered.map((entry, index) => {
              const selected = index === clampedIndex;
              const isCurrent =
                !entry.external && isAdminNavItemActive(pathname, entry.href, allHrefs);
              return (
                <button
                  key={entry.id}
                  id={`${listboxId}-opt-${index}`}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  aria-selected={selected}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => executeEntry(entry)}
                  className={`flex w-full items-start justify-between gap-3 rounded-2xl px-3.5 py-2.5 text-left outline-hidden transition-[background-color,color] duration-150 focus-visible:ring-2 focus-visible:ring-brand-cyan ${
                    selected
                      ? "mnt-obsidian-nav-active text-brand-surface-foreground"
                      : "text-brand-surface-foreground/90 hover:bg-studio-frame-elevated/75"
                  }`}
                >
                  <span className="flex min-w-0 items-start gap-3">
                    <span
                      className={`mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-xl border ${
                        selected
                          ? "border-brand-cyan/45 bg-brand-cyan-muted text-brand-cyan"
                          : "border-studio-frame-border bg-studio-frame-elevated text-brand-surface-muted"
                      }`}
                    >
                      <AdminModuleIcon href={entry.href} className="size-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                        <span>{entry.label}</span>
                        {isCurrent ? (
                          <span className="rounded-full bg-brand-cyan px-2 py-0.5 text-[10px] font-bold text-brand-cyan-foreground">
                            Actual
                          </span>
                        ) : null}
                      </span>
                      <span className="mt-0.5 block text-xs text-brand-surface-muted">
                        {entry.description}
                      </span>
                    </span>
                  </span>
                  <span className="shrink-0 rounded-full border border-studio-frame-border bg-studio-frame-elevated px-2.5 py-0.5 text-[11px] font-medium text-brand-surface-muted">
                    {entry.groupTitle}
                  </span>
                </button>
              );
            })}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-studio-frame-border/90 bg-studio-frame-elevated/75 px-5 py-2.5 text-xs text-brand-surface-muted">
          <span>
            Filtrado para <strong className="text-brand-surface-foreground">{roleLabel}</strong> ·
            Anillo {ring}
          </span>
          <span className="font-mono text-brand-cyan">↑↓ · Enter · Esc</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return Boolean(target.closest('[contenteditable="true"], [contenteditable=""]'));
}

export function AdminShellClient({
  items,
  role,
  maskedEmail,
  roleLabel,
  ring,
  unreadNotificationsCount = 0,
  unreadReleaseNotesCount = 0,
  signOutSlot,
  children,
}: AdminShellClientProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [tooltip, setTooltip] = useState<FloatingTooltipState | null>(null);
  const sidebarCollapsed = useSyncExternalStore(
    subscribeSidebarCollapsed,
    readSidebarCollapsedSnapshot,
    getSidebarCollapsedServerSnapshot,
  );
  const toggleButtonRef = useRef<HTMLButtonElement>(null);
  const collapseToggleRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const toggleSidebarCollapsed = useCallback(() => {
    setTooltip(null);
    writeSidebarCollapsed(!readSidebarCollapsedSnapshot());
    window.requestAnimationFrame(() => {
      collapseToggleRef.current?.focus();
    });
  }, []);

  const expandSidebarFromGroup = useCallback(() => {
    setTooltip(null);
    writeSidebarCollapsed(false);
  }, []);

  const showFloatingTooltip = useCallback((target: HTMLElement, label: string, detail?: string) => {
    const rect = target.getBoundingClientRect();
    setTooltip({
      label,
      detail,
      top: rect.top + rect.height / 2,
      left: rect.right + 12,
    });
  }, []);

  const hideFloatingTooltip = useCallback(() => {
    setTooltip(null);
  }, []);

  const openPalette = useCallback(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setTooltip(null);
    setMobileOpen(false);
    setHelpOpen(false);
    setPaletteOpen(true);
  }, []);

  const closePalette = useCallback(() => {
    setPaletteOpen(false);
    const target = previousFocusRef.current;
    previousFocusRef.current = null;
    if (target && target.isConnected) {
      window.requestAnimationFrame(() => target.focus());
    }
  }, []);

  const openHelp = useCallback(() => {
    setTooltip(null);
    setMobileOpen(false);
    setPaletteOpen(false);
    setHelpOpen(true);
  }, []);

  const closeHelp = useCallback(() => {
    setHelpOpen(false);
  }, []);

  const closeMobile = useCallback((restoreFocus = false) => {
    setMobileOpen(false);
    if (restoreFocus) {
      window.requestAnimationFrame(() => toggleButtonRef.current?.focus());
    }
  }, []);

  const handleRouteChange = useCallback(() => {
    setTooltip(null);
    setMobileOpen(false);
    setPaletteOpen(false);
    setHelpOpen(false);
  }, []);

  useEffect(() => {
    if (!mobileOpen && !paletteOpen) return;
    return lockDocumentScroll();
  }, [mobileOpen, paletteOpen]);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(min-width: 1024px)");
    function handleBreakpoint(event: MediaQueryListEvent) {
      if (event.matches) {
        setMobileOpen(false);
      }
    }
    mediaQuery.addEventListener("change", handleBreakpoint);
    return () => mediaQuery.removeEventListener("change", handleBreakpoint);
  }, []);

  useEffect(() => {
    function handleGlobalKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        if (!paletteOpen && document.querySelector('[aria-modal="true"], dialog[open]')) {
          return;
        }
        event.preventDefault();
        if (paletteOpen) {
          closePalette();
        } else {
          openPalette();
        }
      } else if (
        event.key === "?" &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.isComposing &&
        !event.defaultPrevented &&
        !paletteOpen &&
        !isEditableElement(event.target) &&
        (helpOpen || !document.querySelector('[aria-modal="true"], dialog[open]'))
      ) {
        event.preventDefault();
        setHelpOpen((open) => !open);
        setMobileOpen(false);
      } else if (event.key === "Escape") {
        if (helpOpen) {
          event.preventDefault();
          closeHelp();
        } else if (paletteOpen) {
          event.preventDefault();
          closePalette();
        } else if (mobileOpen) {
          event.preventDefault();
          closeMobile(true);
        }
      }
    }
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [helpOpen, mobileOpen, paletteOpen, openPalette, closePalette, closeHelp, closeMobile]);

  return (
    <div className="mnt-obsidian-frame flex min-h-screen flex-col bg-studio-frame text-brand-surface-foreground lg:flex-row">
      <Suspense fallback={null}>
        <RouteChangeCloser onRouteChange={handleRouteChange} />
      </Suspense>

      {/* Desktop Obsidian Collapsible Sidebar (256px ↔ 76px) */}
      <aside
        data-testid="admin-desktop-sidebar"
        data-collapsed={sidebarCollapsed ? "true" : "false"}
        className={`hidden shrink-0 flex-col bg-transparent text-brand-surface-foreground transition-[width] duration-250 ease-out lg:sticky lg:top-0 lg:flex lg:h-screen ${
          sidebarCollapsed ? "lg:w-[76px]" : "lg:w-64"
        }`}
      >
        {/* Brand + Collapse Toggle */}
        <div
          className={`flex h-16 shrink-0 items-center border-b border-studio-frame-border/75 ${
            sidebarCollapsed ? "justify-center px-2" : "justify-between gap-2 px-4"
          }`}
        >
          <Link
            href="/admin"
            prefetch={false}
            aria-label={sidebarCollapsed ? "Inicio del panel administrativo" : undefined}
            onMouseEnter={(event) => {
              if (sidebarCollapsed) {
                showFloatingTooltip(event.currentTarget, "Consola operativa", "Inicio del panel");
              }
            }}
            onMouseLeave={hideFloatingTooltip}
            onFocus={(event) => {
              if (sidebarCollapsed) {
                showFloatingTooltip(event.currentTarget, "Consola operativa", "Inicio del panel");
              }
            }}
            onBlur={hideFloatingTooltip}
            className="rounded-lg outline-hidden focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-studio-frame"
          >
            {sidebarCollapsed ? (
              <BrandMark size={32} variant="on-dark" />
            ) : (
              <BrandWordmark variant="on-dark" size={30} subtitle="Consola operativa" />
            )}
          </Link>
          {!sidebarCollapsed ? (
            <button
              ref={collapseToggleRef}
              type="button"
              onClick={toggleSidebarCollapsed}
              data-testid="admin-sidebar-collapse-toggle"
              aria-label="Colapsar menú lateral"
              aria-pressed={false}
              title="Colapsar menú lateral"
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl border border-studio-frame-border bg-studio-frame-elevated/85 text-brand-surface-muted outline-hidden transition-[background-color,color,border-color,scale] duration-150 hover:border-brand-cyan/60 hover:bg-studio-frame-elevated hover:text-brand-surface-foreground focus-visible:ring-2 focus-visible:ring-brand-cyan motion-safe:active:scale-95"
            >
              <PanelLeftClose className="size-4" strokeWidth={1.9} aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {/* Expand Button (only in collapsed 76px rail) + Quick Search Trigger (⌘K) */}
        <div
          className={`space-y-2 border-b border-studio-frame-border/75 py-3 ${
            sidebarCollapsed ? "px-2.5" : "px-3"
          }`}
        >
          {sidebarCollapsed ? (
            <button
              ref={collapseToggleRef}
              type="button"
              onClick={toggleSidebarCollapsed}
              data-testid="admin-sidebar-collapse-toggle"
              aria-label="Expandir menú lateral"
              aria-pressed={true}
              onMouseEnter={(event) =>
                showFloatingTooltip(event.currentTarget, "Expandir menú lateral")
              }
              onMouseLeave={hideFloatingTooltip}
              onFocus={(event) => showFloatingTooltip(event.currentTarget, "Expandir menú lateral")}
              onBlur={hideFloatingTooltip}
              className="flex min-h-10 w-full items-center justify-center rounded-xl border border-studio-frame-border bg-studio-frame-elevated/85 text-brand-surface-muted outline-hidden transition-[background-color,color,border-color,scale] duration-150 hover:border-brand-cyan/60 hover:text-brand-cyan focus-visible:ring-2 focus-visible:ring-brand-cyan motion-safe:active:scale-95"
            >
              <PanelLeftOpen className="size-4" strokeWidth={1.9} aria-hidden="true" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={openPalette}
            aria-label={sidebarCollapsed ? "Buscar módulo (⌘K)" : undefined}
            onMouseEnter={(event) => {
              if (sidebarCollapsed) {
                showFloatingTooltip(event.currentTarget, "Buscar módulo", "Atajo ⌘K");
              }
            }}
            onMouseLeave={hideFloatingTooltip}
            onFocus={(event) => {
              if (sidebarCollapsed) {
                showFloatingTooltip(event.currentTarget, "Buscar módulo", "Atajo ⌘K");
              }
            }}
            onBlur={hideFloatingTooltip}
            className={`flex min-h-10 w-full items-center rounded-xl border border-studio-frame-border bg-studio-frame-elevated/90 text-left text-xs font-medium text-brand-surface-muted shadow-2xs outline-hidden transition-[border-color,background-color,color,scale] duration-150 hover:border-brand-cyan/60 hover:bg-studio-frame-elevated hover:text-brand-surface-foreground focus-visible:ring-2 focus-visible:ring-brand-cyan motion-safe:active:scale-[0.985] ${
              sidebarCollapsed ? "justify-center px-0" : "justify-between gap-2 px-3"
            }`}
          >
            <span className="flex items-center gap-2 truncate">
              <Search
                className="size-3.5 shrink-0 text-brand-cyan"
                strokeWidth={2.1}
                aria-hidden="true"
              />
              {!sidebarCollapsed ? <span>Buscar módulo…</span> : null}
            </span>
            {!sidebarCollapsed ? (
              <kbd
                aria-hidden="true"
                className="rounded-md border border-studio-frame-border bg-studio-frame px-1.5 py-0.5 font-mono text-[10px] text-brand-cyan after:content-['⌘K']"
              />
            ) : null}
          </button>
        </div>

        {/* Living Navigation Rail */}
        <nav
          aria-label="Navegación administrativa"
          onScroll={hideFloatingTooltip}
          className="flex-1 overflow-y-auto overscroll-contain"
        >
          <Suspense
            fallback={
              <SidebarNavList
                items={items}
                pathname={null}
                unreadNotificationsCount={unreadNotificationsCount}
                unreadReleaseNotesCount={unreadReleaseNotesCount}
                collapsed={sidebarCollapsed}
                onExpandWithGroup={expandSidebarFromGroup}
                onTooltipShow={showFloatingTooltip}
                onTooltipHide={hideFloatingTooltip}
              />
            }
          >
            <ActiveSidebarNavList
              items={items}
              unreadNotificationsCount={unreadNotificationsCount}
              unreadReleaseNotesCount={unreadReleaseNotesCount}
              collapsed={sidebarCollapsed}
              onExpandWithGroup={expandSidebarFromGroup}
              onTooltipShow={showFloatingTooltip}
              onTooltipHide={hideFloatingTooltip}
            />
          </Suspense>
        </nav>

        {/* Bottom Operator Identity Card */}
        <div
          className={`shrink-0 border-t border-studio-frame-border/75 ${
            sidebarCollapsed ? "p-2.5" : "p-3"
          }`}
        >
          <div
            onMouseEnter={(event) => {
              if (sidebarCollapsed) {
                showFloatingTooltip(
                  event.currentTarget,
                  maskedEmail,
                  `${roleLabel} · Anillo ${ring} · MFA verificado`,
                );
              }
            }}
            onMouseLeave={hideFloatingTooltip}
            className={`rounded-2xl border border-studio-frame-border/80 bg-studio-frame-elevated/85 ${
              sidebarCollapsed ? "flex justify-center p-2" : "p-2.5"
            }`}
          >
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="relative inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-cyan-muted font-mono text-xs font-bold text-brand-cyan uppercase ring-1 ring-brand-cyan/40"
              >
                {maskedEmail.slice(0, 2)}
                <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full bg-success ring-2 ring-studio-frame" />
              </span>
              {!sidebarCollapsed ? (
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-brand-surface-foreground">
                    {maskedEmail}
                  </p>
                  <p className="truncate text-[11px] text-brand-surface-muted">{roleLabel}</p>
                </div>
              ) : (
                <span className="sr-only">
                  Operador activo: {maskedEmail}, {roleLabel}, Anillo {ring}, MFA verificado
                </span>
              )}
            </div>
            {!sidebarCollapsed ? (
              <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-studio-frame-border/70 pt-2 text-[11px] text-brand-surface-muted">
                <span>Anillo {ring}</span>
                <span className="shrink-0 rounded-full bg-brand-cyan-muted px-2 py-0.5 font-mono text-[10px] font-semibold text-brand-cyan ring-1 ring-brand-cyan/35">
                  MFA verificado
                </span>
              </div>
            ) : null}
          </div>
        </div>
      </aside>

      {/* Collapsed Sidebar Floating Tooltip (never clipped by scroll container) */}
      {sidebarCollapsed && tooltip ? (
        <div
          aria-hidden="true"
          style={{ top: tooltip.top, left: tooltip.left }}
          className="pointer-events-none fixed z-50 -translate-y-1/2 rounded-xl border border-studio-frame-border bg-studio-frame px-3 py-1.5 text-brand-surface-foreground shadow-xl"
        >
          <p className="text-xs font-semibold whitespace-nowrap">{tooltip.label}</p>
          {tooltip.detail ? (
            <p className="mt-0.5 text-[11px] whitespace-nowrap text-brand-cyan">{tooltip.detail}</p>
          ) : null}
        </div>
      ) : null}

      {/* Floating Rounded Inner Canvas (Propuesta A Signature Architectural Lift) */}
      <div className="flex min-w-0 flex-1 flex-col lg:p-2.5 lg:pl-0">
        <div className="mnt-obsidian-canvas flex min-h-screen min-w-0 flex-1 flex-col overflow-clip bg-studio-canvas text-foreground lg:min-h-[calc(100vh-1.25rem)] lg:rounded-[26px] lg:border lg:border-brand-surface-foreground/12 lg:shadow-2xl">
          {/* Compact Crystalline Topbar */}
          <header className="mnt-obsidian-topbar sticky top-0 z-30 border-b border-border/75">
            <div className="mx-auto flex h-14 w-full max-w-[1600px] items-center justify-between gap-2 px-4 sm:gap-3 sm:px-6 lg:px-7">
              <div className="flex min-w-0 shrink-0 items-center gap-3 lg:shrink">
                <Link
                  href="/admin"
                  prefetch={false}
                  className="inline-flex shrink-0 items-center gap-2 rounded-md outline-hidden focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
                >
                  <BrandMark size={28} variant="on-light" />
                  <span className="text-sm font-bold tracking-tight whitespace-nowrap text-foreground">
                    Admin<span className="sr-only"> — inicio</span>
                  </span>
                </Link>
                <Suspense fallback={<DesktopBreadcrumbView items={items} pathname={null} />}>
                  <ActiveDesktopBreadcrumb items={items} />
                </Suspense>
              </div>

              <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={openPalette}
                  title="Ir a módulo (⌘K)"
                  className="inline-flex min-h-9 min-w-9 items-center justify-center gap-2 rounded-full border border-border/90 bg-secondary/75 px-2.5 text-xs font-medium whitespace-nowrap text-foreground shadow-2xs outline-hidden transition-[border-color,background-color,color,scale] duration-150 hover:border-primary/60 hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-safe:active:scale-[0.975] lg:px-3.5"
                >
                  <Search
                    className="size-3.5 shrink-0 text-primary"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                  <span className="sr-only lg:not-sr-only">Ir a módulo</span>
                  <kbd
                    aria-hidden="true"
                    className="hidden rounded-full border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] text-secondary-foreground after:content-['⌘K'] xl:inline"
                  />
                </button>
                <Link
                  href="/admin/notificaciones"
                  prefetch={false}
                  title="Notificaciones"
                  data-testid="admin-topbar-notifications-link"
                  className="relative inline-flex min-h-9 min-w-9 items-center justify-center rounded-full border border-border/90 bg-card px-2.5 text-xs font-semibold whitespace-nowrap text-foreground shadow-2xs outline-hidden transition-[border-color,background-color,color,scale] duration-150 hover:border-primary/60 hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-safe:active:scale-[0.975]"
                >
                  <Bell className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span className="sr-only">Notificaciones</span>
                  {unreadNotificationsCount > 0 ? (
                    <span className="ml-1 rounded-full bg-primary px-1.5 py-0.5 font-mono text-[10px] font-bold text-primary-foreground tabular-nums">
                      {unreadNotificationsCount > 99 ? "99+" : unreadNotificationsCount}
                      <span className="sr-only"> sin leer</span>
                    </span>
                  ) : null}
                </Link>
                <button
                  type="button"
                  onClick={() => (helpOpen ? closeHelp() : openHelp())}
                  aria-expanded={helpOpen}
                  aria-label="Ayuda contextual"
                  title="Ayuda contextual (?)"
                  data-testid="admin-contextual-help-trigger"
                  className="relative inline-flex min-h-9 min-w-9 items-center justify-center gap-1 rounded-full border border-border/90 bg-card px-2.5 text-xs font-semibold whitespace-nowrap text-foreground shadow-2xs outline-hidden transition-[border-color,background-color,color,scale] duration-150 hover:border-primary/60 hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-safe:active:scale-[0.975]"
                >
                  <HelpCircle className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span className="hidden xl:inline">?</span>
                  {unreadReleaseNotesCount > 0 ? (
                    <span aria-hidden="true" className="size-2 rounded-full bg-primary" />
                  ) : null}
                </button>
                <Link
                  href="/"
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Ver tienda (se abre en una nueva pestaña)"
                  className="hidden min-h-9 min-w-9 items-center justify-center gap-1.5 rounded-full border border-border/90 bg-card px-2.5 text-xs font-semibold whitespace-nowrap text-foreground shadow-2xs outline-hidden transition-[border-color,background-color,color,scale] duration-150 hover:border-primary/60 hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-safe:active:scale-[0.975] md:inline-flex xl:px-3.5"
                >
                  <span className="sr-only xl:not-sr-only">Ver tienda</span>
                  <ExternalLink className="size-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
                  <span className="sr-only"> (se abre en una nueva pestaña)</span>
                </Link>
                <div className="hidden shrink-0 md:block">{signOutSlot}</div>
                <button
                  ref={toggleButtonRef}
                  type="button"
                  aria-expanded={mobileOpen}
                  aria-controls={mobileOpen ? "admin-mobile-menu" : undefined}
                  onClick={() => setMobileOpen((open) => !open)}
                  className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-foreground shadow-2xs outline-hidden transition-colors hover:border-primary/50 hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background lg:hidden"
                >
                  {mobileOpen ? (
                    <>
                      <span>Cerrar</span>
                      <span className="sr-only"> menú</span>
                    </>
                  ) : (
                    <>
                      <span>Menú</span>
                      <span className="sr-only"> de secciones</span>
                    </>
                  )}
                </button>
              </div>
            </div>
            <Suspense
              fallback={
                <MobileSectionStripView items={items} pathname={null} roleLabel={roleLabel} />
              }
            >
              <ActiveMobileSectionStrip items={items} roleLabel={roleLabel} />
            </Suspense>
          </header>

          {/* Mobile Obsidian Drawer (preserves #admin-mobile-menu + div backdrop contract) */}
          {mobileOpen ? (
            <div className="fixed inset-x-0 top-[5.5rem] bottom-0 z-40 flex lg:hidden">
              <div
                id="admin-mobile-menu"
                className="flex h-full w-72 max-w-[85vw] flex-col border-r border-studio-frame-border bg-studio-frame text-brand-surface-foreground shadow-2xl"
              >
                <div className="border-b border-studio-frame-border px-4 py-3">
                  <p className="truncate text-xs font-semibold text-brand-surface-foreground">
                    {maskedEmail}
                  </p>
                  <p className="mt-1 text-[11px] text-brand-surface-muted">
                    {roleLabel} · Anillo {ring} · MFA verificado
                  </p>
                </div>
                <nav
                  aria-label="Secciones administrativas móvil"
                  className="flex-1 overflow-y-auto overscroll-contain"
                >
                  <Suspense
                    fallback={
                      <SidebarNavList
                        items={items}
                        pathname={null}
                        unreadNotificationsCount={unreadNotificationsCount}
                        unreadReleaseNotesCount={unreadReleaseNotesCount}
                        onNavigate={() => closeMobile(false)}
                      />
                    }
                  >
                    <ActiveSidebarNavList
                      items={items}
                      unreadNotificationsCount={unreadNotificationsCount}
                      unreadReleaseNotesCount={unreadReleaseNotesCount}
                      onNavigate={() => closeMobile(false)}
                    />
                  </Suspense>
                </nav>
                <div className="flex items-center justify-between gap-2 border-t border-studio-frame-border bg-studio-frame-elevated p-3">
                  <Link
                    href="/"
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => closeMobile(false)}
                    className="inline-flex min-h-10 items-center rounded-full border border-studio-frame-border bg-studio-frame px-3.5 text-xs font-semibold text-brand-surface-foreground outline-hidden transition-colors hover:border-brand-cyan focus-visible:ring-2 focus-visible:ring-brand-cyan"
                  >
                    Ver tienda
                    <span className="sr-only"> (se abre en una nueva pestaña)</span>
                  </Link>
                  <div>{signOutSlot}</div>
                </div>
              </div>
              <div
                aria-hidden="true"
                onMouseDown={() => closeMobile(true)}
                className="mnt-backdrop-in flex-1 cursor-pointer bg-studio-frame/65 backdrop-blur-xs"
              />
            </div>
          ) : null}

          <main
            id="admin-content"
            tabIndex={-1}
            className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-5 outline-hidden sm:px-6 lg:px-7 lg:py-6"
          >
            {children}
          </main>
        </div>
      </div>

      {paletteOpen ? (
        <Suspense fallback={null}>
          <AdminCommandPaletteContent
            onClose={closePalette}
            items={items}
            roleLabel={roleLabel}
            ring={ring}
          />
        </Suspense>
      ) : null}
      {helpOpen ? (
        <Suspense fallback={null}>
          <AdminHelpDrawer
            open={helpOpen}
            onClose={closeHelp}
            role={role}
            items={items}
            unreadReleaseNotesCount={unreadReleaseNotesCount}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
