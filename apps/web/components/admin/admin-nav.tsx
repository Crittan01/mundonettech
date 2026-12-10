"use client";

import type { AdminRoleValue } from "@mundonettech/core";
import {
  Bell,
  ChevronDown,
  ExternalLink,
  HelpCircle,
  KeyRound,
  Loader2,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  ShieldCheck,
  X,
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

function SidebarAmbientGlow() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute -top-24 -right-16 size-56 rounded-full bg-brand-cyan/12 blur-3xl" />
      <div className="absolute -bottom-24 -left-16 size-64 rounded-full bg-primary/14 blur-3xl" />
    </div>
  );
}

function SidebarLinkPendingIndicator({ active }: { readonly active: boolean }) {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return (
    <Loader2
      className={`size-3.5 shrink-0 animate-spin motion-reduce:animate-none ${
        active ? "text-primary" : "text-brand-cyan"
      }`}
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
      className={`group relative flex items-center rounded-lg outline-hidden transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-studio-frame ${
        collapsed
          ? "min-h-10 justify-center px-0 py-2 text-sm"
          : pinned
            ? "min-h-10 justify-between gap-2 px-2.5 py-2 text-sm"
            : "min-h-9 justify-between gap-2 px-2.5 py-1.5 text-[13px]"
      } ${
        active
          ? "bg-card font-semibold text-foreground shadow-sm"
          : "font-medium text-brand-surface-foreground/82 hover:bg-studio-frame-elevated/90 hover:text-brand-surface-foreground"
      }`}
    >
      <span className={`flex min-w-0 items-center ${collapsed ? "justify-center" : "gap-2.5"}`}>
        <AdminModuleIcon
          href={item.href}
          className={`${pinned || collapsed ? "size-4" : "size-3.5"} shrink-0 transition-colors duration-150 ${
            active ? "text-primary" : "text-brand-surface-muted group-hover:text-brand-cyan"
          }`}
        />
        {!collapsed ? (
          <span className="truncate">{item.label}</span>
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
          <SidebarLinkPendingIndicator active={active} />
          {badgeCount > 0 ? (
            <span
              data-testid={badgeTestId}
              className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] leading-none font-bold tabular-nums ${
                active
                  ? "bg-primary text-primary-foreground"
                  : "bg-brand-cyan text-brand-cyan-foreground"
              }`}
            >
              <span aria-hidden="true">{badgeCount > 99 ? "99+" : badgeCount}</span>
              <span className="sr-only"> ({badgeCount} pendientes)</span>
            </span>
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
    <div className={`space-y-3 py-3 ${collapsed ? "px-2" : "px-3"}`}>
      {pinned.length > 0 ? (
        <ul className="space-y-0.5">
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
        <div className="border-t border-studio-frame-border/65" role="separator" />
      ) : null}

      {groups.length > 0 ? (
        <div className="space-y-0.5">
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
              <div key={group.id}>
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
                  className={`group relative flex min-h-10 w-full items-center rounded-lg text-left text-[13px] outline-hidden transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-studio-frame ${
                    collapsed ? "justify-center px-0 py-2" : "justify-between gap-2 px-2.5 py-2"
                  } ${
                    hasActiveChild
                      ? "bg-studio-frame-elevated/70 font-semibold text-brand-surface-foreground"
                      : isOpen
                        ? "bg-studio-frame-elevated/55 font-semibold text-brand-surface-foreground"
                        : "font-medium text-brand-surface-foreground/80 hover:bg-studio-frame-elevated/75 hover:text-brand-surface-foreground"
                  }`}
                >
                  {collapsed && hasActiveChild ? (
                    <span
                      aria-hidden="true"
                      className="absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-brand-cyan"
                    />
                  ) : null}
                  <span
                    className={`flex min-w-0 items-center ${collapsed ? "justify-center" : "gap-2.5"}`}
                  >
                    <AdminGroupIcon
                      groupId={group.id}
                      className={`size-4 shrink-0 transition-colors duration-150 ${
                        isOpen || hasActiveChild
                          ? "text-brand-cyan"
                          : "text-brand-surface-muted group-hover:text-brand-cyan"
                      }`}
                    />
                    {!collapsed ? <span className="truncate">{group.title}</span> : null}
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
                          className="rounded-full bg-brand-cyan px-1.5 py-0.5 font-mono text-[10px] leading-none font-bold text-brand-cyan-foreground tabular-nums"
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
                    <ul className="mt-0.5 ml-3.5 space-y-0.5 border-l border-studio-frame-border/70 py-1 pl-2.5">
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

function SidebarUserFooter({
  items,
  maskedEmail,
  roleLabel,
  ring,
  collapsed = false,
  signOutSlot,
  onNavigate,
  onTooltipShow,
  onTooltipHide,
}: {
  readonly items: readonly AdminNavItem[];
  readonly maskedEmail: string;
  readonly roleLabel: string;
  readonly ring: number;
  readonly collapsed?: boolean;
  readonly signOutSlot: ReactNode;
  readonly onNavigate?: (() => void) | undefined;
  readonly onTooltipShow?:
    ((target: HTMLElement, label: string, detail?: string) => void) | undefined;
  readonly onTooltipHide?: (() => void) | undefined;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  const canSecurity = useMemo(
    () => items.some((item) => item.href === "/admin/seguridad"),
    [items],
  );
  const canHelp = useMemo(() => items.some((item) => item.href === "/admin/ayuda"), [items]);

  useEffect(() => {
    if (!menuOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        setMenuOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [menuOpen]);

  return (
    <div
      className={`relative z-20 shrink-0 border-t border-studio-frame-border/65 ${
        collapsed ? "p-2" : "p-2.5"
      }`}
    >
      <div className="relative">
        <button
          type="button"
          onClick={() => {
            onTooltipHide?.();
            setMenuOpen((open) => !open);
          }}
          onMouseEnter={(event) => {
            if (collapsed && !menuOpen && onTooltipShow) {
              onTooltipShow(
                event.currentTarget,
                maskedEmail,
                `${roleLabel} · Anillo ${ring} · MFA verificado`,
              );
            }
          }}
          onMouseLeave={onTooltipHide}
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? menuId : undefined}
          aria-label={collapsed ? `Cuenta de ${maskedEmail} (${roleLabel})` : undefined}
          data-testid="admin-user-menu-trigger"
          className={`flex min-h-11 w-full items-center rounded-lg text-left outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-studio-frame ${
            collapsed ? "justify-center p-1.5" : "gap-2.5 px-2 py-2"
          } ${
            menuOpen
              ? "bg-studio-frame-elevated text-brand-surface-foreground"
              : "hover:bg-studio-frame-elevated/80"
          }`}
        >
          <span
            aria-hidden="true"
            className="relative inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-cyan-muted font-mono text-xs font-bold text-brand-cyan uppercase ring-1 ring-brand-cyan/40"
          >
            {maskedEmail.slice(0, 2)}
            <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full bg-success ring-2 ring-studio-frame" />
          </span>
          {!collapsed ? (
            <>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-semibold text-brand-surface-foreground">
                  {maskedEmail}
                </span>
                <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-brand-surface-muted">
                  <ShieldCheck className="size-3 shrink-0 text-brand-cyan" aria-hidden="true" />
                  <span className="truncate">{roleLabel}</span>
                </span>
              </span>
              <ChevronDown
                className={`size-3.5 shrink-0 text-brand-surface-muted transition-transform duration-150 ${
                  menuOpen ? "rotate-180 text-brand-cyan" : ""
                }`}
                aria-hidden="true"
              />
            </>
          ) : (
            <span className="sr-only">
              Operador activo: {maskedEmail}, {roleLabel}, Anillo {ring}, MFA verificado
            </span>
          )}
        </button>

        {menuOpen ? (
          <>
            <div
              aria-hidden="true"
              className="fixed inset-0 z-40"
              onMouseDown={() => setMenuOpen(false)}
            />
            <div
              id={menuId}
              role="region"
              aria-label="Opciones de cuenta administrativa"
              className={`absolute z-50 overflow-hidden rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-2xl ${
                collapsed ? "bottom-0 left-full ml-2 w-56" : "right-0 bottom-full left-0 mb-2"
              }`}
            >
              <div className="border-b border-border/70 px-2.5 py-2">
                <p className="truncate text-xs font-semibold text-foreground">{maskedEmail}</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {roleLabel} · Anillo {ring} · MFA verificado
                </p>
              </div>
              <div className="mt-1 space-y-0.5">
                {canSecurity ? (
                  <Link
                    href="/admin/seguridad"
                    prefetch={false}
                    onClick={() => {
                      setMenuOpen(false);
                      onNavigate?.();
                    }}
                    className="flex min-h-9 items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-foreground outline-hidden transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <KeyRound
                      className="size-3.5 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <span>Seguridad y MFA</span>
                  </Link>
                ) : null}
                {canHelp ? (
                  <Link
                    href="/admin/ayuda"
                    prefetch={false}
                    onClick={() => {
                      setMenuOpen(false);
                      onNavigate?.();
                    }}
                    className="flex min-h-9 items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-foreground outline-hidden transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <HelpCircle
                      className="size-3.5 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <span>Centro de ayuda</span>
                  </Link>
                ) : null}
                <div className="my-1 border-t border-border/70" role="separator" />
                {signOutSlot}
              </div>
            </div>
          </>
        ) : null}
      </div>
    </div>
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
            className="rounded-sm text-xs font-semibold tracking-wider text-muted-foreground uppercase outline-hidden transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            Panel
          </Link>
        </li>
        {breadcrumb.groupTitle ? (
          <>
            <li aria-hidden="true" className="hidden text-muted-foreground/60 xl:list-item">
              /
            </li>
            <li className="hidden min-w-0 truncate text-xs font-medium text-muted-foreground xl:list-item">
              {breadcrumb.groupTitle}
            </li>
          </>
        ) : null}
        <li aria-hidden="true" className="text-muted-foreground/60">
          /
        </li>
        <li className="min-w-0 truncate">
          {breadcrumb.subLabel && breadcrumb.itemHref ? (
            <Link
              href={breadcrumb.itemHref}
              prefetch={false}
              className="rounded-sm text-sm font-medium text-muted-foreground outline-hidden transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              {breadcrumb.itemLabel}
            </Link>
          ) : (
            <span aria-current="page" className="text-sm font-semibold text-foreground">
              {breadcrumb.itemLabel}
            </span>
          )}
        </li>
        {breadcrumb.subLabel ? (
          <>
            <li aria-hidden="true" className="text-muted-foreground/60">
              /
            </li>
            <li className="min-w-0 truncate">
              <span aria-current="page" className="text-sm font-semibold text-foreground">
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

function ActiveMobileSectionTitle({ items }: { readonly items: readonly AdminNavItem[] }) {
  const pathname = usePathname() ?? "/admin";
  const breadcrumb = useMemo(() => resolveAdminBreadcrumb(pathname, items), [pathname, items]);
  return (
    <span className="truncate text-xs font-medium text-brand-surface-muted sm:text-sm">
      {breadcrumb.itemLabel}
    </span>
  );
}

function ActiveAdminHubNav({
  items,
  unreadNotificationsCount = 0,
  unreadReleaseNotesCount = 0,
}: {
  readonly items: readonly AdminNavItem[];
  readonly unreadNotificationsCount?: number;
  readonly unreadReleaseNotesCount?: number;
}) {
  const pathname = usePathname();
  const hub = useMemo(() => {
    if (!pathname) return null;
    const breadcrumb = resolveAdminBreadcrumb(pathname, items);
    if (breadcrumb.subLabel !== null || !breadcrumb.itemHref) return null;

    const { pinned, groups } = splitAdminNavigation(items);
    const activeGroupId = resolveActiveAdminNavGroupId(pathname, items);
    if (activeGroupId) {
      const group = groups.find((entry) => entry.id === activeGroupId);
      if (!group || group.items.length < 2) return null;
      return {
        title: group.title,
        activeHref: breadcrumb.itemHref,
        siblings: group.items,
      };
    }

    if (pinned.length > 1 && pinned.some((item) => item.href === breadcrumb.itemHref)) {
      return {
        title: "Principal",
        activeHref: breadcrumb.itemHref,
        siblings: pinned,
      };
    }

    return null;
  }, [items, pathname]);

  if (!hub) return null;

  return (
    <nav
      aria-label={`Módulos de ${hub.title}`}
      data-testid="admin-hub-nav"
      className="mnt-tabs-scroll mb-5 flex items-center gap-1 overflow-x-auto rounded-xl border border-border/80 bg-card p-1.5 shadow-2xs"
    >
      {hub.siblings.map((sibling) => {
        const active = sibling.href === hub.activeHref;
        const badgeCount =
          sibling.href === "/admin/notificaciones"
            ? unreadNotificationsCount
            : sibling.href === "/admin/ayuda"
              ? unreadReleaseNotesCount
              : 0;
        const content = (
          <>
            <AdminModuleIcon
              href={sibling.href}
              className={`size-3.5 shrink-0 ${
                active ? "text-primary-foreground" : "text-muted-foreground"
              }`}
            />
            <span>{sibling.label}</span>
            {badgeCount > 0 ? (
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] leading-none font-bold tabular-nums ${
                  active ? "bg-card text-primary" : "bg-secondary text-secondary-foreground"
                }`}
              >
                {badgeCount > 99 ? "99+" : badgeCount}
              </span>
            ) : null}
          </>
        );

        if (active) {
          return (
            <span
              key={sibling.href}
              aria-current="page"
              className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-primary-foreground shadow-2xs sm:min-h-9"
            >
              {content}
            </span>
          );
        }

        return (
          <Link
            key={sibling.href}
            href={sibling.href}
            prefetch={false}
            className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap text-muted-foreground outline-hidden transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9"
          >
            {content}
          </Link>
        );
      })}
    </nav>
  );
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
    <div className="mnt-admin-studio fixed inset-0 z-50 flex items-start justify-center px-4 pt-14 sm:pt-24">
      <div
        aria-hidden="true"
        onMouseDown={onClose}
        className="mnt-backdrop-in fixed inset-0 bg-studio-frame/60 backdrop-blur-xs"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={handleDialogKeyDown}
        className="mnt-palette-in relative z-10 w-full max-w-xl overflow-hidden rounded-xl border border-border bg-card text-foreground shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-border/80 px-4 py-3 transition-shadow focus-within:ring-2 focus-within:ring-ring focus-within:ring-inset">
          <Search className="size-4 shrink-0 text-primary" strokeWidth={2.2} aria-hidden="true" />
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
            className="w-full rounded-md bg-transparent text-base text-foreground outline-hidden placeholder:text-muted-foreground sm:text-sm"
          />
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-8 shrink-0 items-center rounded-lg border border-border bg-secondary px-2.5 text-xs font-semibold text-foreground outline-hidden transition-colors hover:border-primary/40 hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            Cerrar
          </button>
        </div>
        {filtered.length === 0 ? (
          <p
            role="status"
            aria-live="polite"
            className="px-5 py-10 text-center text-sm text-muted-foreground"
          >
            No hay módulos autorizados que coincidan con «{query}».
          </p>
        ) : (
          <div
            id={listboxId}
            role="listbox"
            aria-label="Módulos autorizados"
            className="max-h-80 overflow-y-auto p-2"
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
                  className={`flex w-full items-start justify-between gap-3 rounded-xl px-3 py-2.5 text-left outline-hidden transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring ${
                    selected ? "bg-accent text-foreground" : "text-foreground hover:bg-secondary/75"
                  }`}
                >
                  <span className="flex min-w-0 items-start gap-2.5">
                    <span
                      className={`mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-lg border ${
                        selected
                          ? "border-primary/25 bg-card text-primary shadow-2xs"
                          : "border-border/80 bg-secondary text-muted-foreground"
                      }`}
                    >
                      <AdminModuleIcon href={entry.href} className="size-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                        <span>{entry.label}</span>
                        {isCurrent ? (
                          <span className="rounded-md bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground">
                            Actual
                          </span>
                        ) : null}
                      </span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {entry.description}
                      </span>
                    </span>
                  </span>
                  <span className="shrink-0 rounded-md border border-border/80 bg-secondary px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                    {entry.groupTitle}
                  </span>
                </button>
              );
            })}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/80 bg-secondary/50 px-4 py-2.5 text-xs text-muted-foreground">
          <span>
            Filtrado para <strong className="text-foreground">{roleLabel}</strong> · Anillo {ring}
          </span>
          <span className="font-mono text-primary">↑↓ · Enter · Esc</span>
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
    <div className="mnt-admin-studio flex min-h-screen flex-col bg-studio-canvas text-foreground lg:flex-row">
      <Suspense fallback={null}>
        <RouteChangeCloser onRouteChange={handleRouteChange} />
      </Suspense>

      {/* Desktop Studio Sidebar (256px ↔ 72px) */}
      <aside
        aria-label="Menú lateral de navegación"
        data-testid="admin-desktop-sidebar"
        data-collapsed={sidebarCollapsed ? "true" : "false"}
        className={`relative hidden shrink-0 flex-col bg-studio-frame text-brand-surface-foreground transition-[width] duration-200 ease-out lg:sticky lg:top-0 lg:flex lg:h-screen lg:border-r lg:border-studio-frame-border/60 ${
          sidebarCollapsed ? "lg:w-[72px]" : "lg:w-64"
        }`}
      >
        <SidebarAmbientGlow />

        {/* Brand + Collapse Toggle (h-14 aligns cleanly with desktop topbar) */}
        <div
          className={`relative z-10 flex h-14 shrink-0 items-center border-b border-studio-frame-border/65 ${
            sidebarCollapsed ? "justify-center px-2" : "justify-between gap-2 px-4"
          }`}
        >
          <Link
            href="/admin"
            prefetch={false}
            aria-label={sidebarCollapsed ? "Inicio del panel administrativo" : undefined}
            onMouseEnter={(event) => {
              if (sidebarCollapsed) {
                showFloatingTooltip(event.currentTarget, "Panel administrativo", "Inicio");
              }
            }}
            onMouseLeave={hideFloatingTooltip}
            onFocus={(event) => {
              if (sidebarCollapsed) {
                showFloatingTooltip(event.currentTarget, "Panel administrativo", "Inicio");
              }
            }}
            onBlur={hideFloatingTooltip}
            className="rounded-lg outline-hidden focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-studio-frame"
          >
            {sidebarCollapsed ? (
              <BrandMark size={28} variant="on-dark" />
            ) : (
              <BrandWordmark variant="on-dark" size={28} subtitle="Panel admin" />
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
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-studio-frame-border/80 bg-studio-frame-elevated/70 text-brand-surface-muted outline-hidden transition-colors hover:border-brand-cyan/60 hover:bg-studio-frame-elevated hover:text-brand-surface-foreground focus-visible:ring-2 focus-visible:ring-brand-cyan"
            >
              <PanelLeftClose className="size-4" strokeWidth={1.9} aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {/* Expand Toggle (collapsed only) + Quick Search Trigger */}
        <div
          className={`relative z-10 space-y-2 border-b border-studio-frame-border/65 py-2.5 ${
            sidebarCollapsed ? "px-2" : "px-3"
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
              className="flex min-h-9 w-full items-center justify-center rounded-lg border border-studio-frame-border/80 bg-studio-frame-elevated/70 text-brand-surface-muted outline-hidden transition-colors hover:border-brand-cyan/60 hover:text-brand-cyan focus-visible:ring-2 focus-visible:ring-brand-cyan"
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
            className={`flex min-h-9 w-full items-center rounded-lg border border-studio-frame-border/80 bg-studio-frame-elevated/75 text-left text-xs font-medium text-brand-surface-muted outline-hidden transition-colors hover:border-brand-cyan/50 hover:bg-studio-frame-elevated hover:text-brand-surface-foreground focus-visible:ring-2 focus-visible:ring-brand-cyan ${
              sidebarCollapsed ? "justify-center px-0" : "justify-between gap-2 px-2.5"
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
                className="rounded border border-studio-frame-border bg-studio-frame px-1.5 py-0.5 font-mono text-[10px] text-brand-cyan after:content-['⌘K']"
              />
            ) : null}
          </button>
        </div>

        {/* Navigation Rail */}
        <nav
          aria-label="Navegación administrativa"
          onScroll={hideFloatingTooltip}
          className="relative z-10 flex-1 overflow-y-auto overscroll-contain"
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

        {/* Bottom Operator Identity + Dropdown Menu */}
        <SidebarUserFooter
          items={items}
          maskedEmail={maskedEmail}
          roleLabel={roleLabel}
          ring={ring}
          collapsed={sidebarCollapsed}
          signOutSlot={signOutSlot}
          onTooltipShow={showFloatingTooltip}
          onTooltipHide={hideFloatingTooltip}
        />
      </aside>

      {/* Collapsed Sidebar Floating Tooltip */}
      {sidebarCollapsed && tooltip ? (
        <div
          aria-hidden="true"
          style={{ top: tooltip.top, left: tooltip.left }}
          className="pointer-events-none fixed z-50 -translate-y-1/2 rounded-lg border border-studio-frame-border bg-studio-frame px-3 py-1.5 text-brand-surface-foreground shadow-xl"
        >
          <p className="text-xs font-semibold whitespace-nowrap">{tooltip.label}</p>
          {tooltip.detail ? (
            <p className="mt-0.5 text-[11px] whitespace-nowrap text-brand-cyan">{tooltip.detail}</p>
          ) : null}
        </div>
      ) : null}

      {/* Main Content Column (Full-bleed calm light canvas) */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Single-row Adaptive Topbar: dark compact bar (< lg), calm light bar (lg+) */}
        <header className="sticky top-0 z-30 border-b border-studio-frame-border/70 bg-studio-frame text-brand-surface-foreground shadow-xs lg:border-border/80 lg:bg-card/90 lg:text-foreground lg:shadow-none lg:backdrop-blur-md">
          <div className="mx-auto flex h-13 w-full max-w-[1600px] items-center justify-between gap-2 px-3 sm:px-5 lg:h-14 lg:px-8 short-landscape:h-11">
            <div className="flex min-w-0 items-center gap-2">
              <Link
                href="/admin"
                prefetch={false}
                className="inline-flex min-h-9 shrink-0 items-center gap-2 rounded-lg outline-hidden focus-visible:ring-2 focus-visible:ring-brand-cyan lg:hidden"
              >
                <BrandMark size={26} variant="on-dark" />
                <span className="hidden text-sm font-bold tracking-tight whitespace-nowrap text-brand-surface-foreground sm:inline">
                  Admin
                </span>
                <span className="sr-only">Panel administrativo — inicio</span>
              </Link>
              <span
                aria-hidden="true"
                className="hidden text-brand-surface-muted/50 select-none sm:inline lg:hidden"
              >
                /
              </span>
              <div className="min-w-0 truncate lg:hidden">
                <Suspense
                  fallback={
                    <span className="text-xs font-medium text-brand-surface-muted">Panel</span>
                  }
                >
                  <ActiveMobileSectionTitle items={items} />
                </Suspense>
              </div>
              <Suspense fallback={<DesktopBreadcrumbView items={items} pathname={null} />}>
                <ActiveDesktopBreadcrumb items={items} />
              </Suspense>
            </div>

            <div className="flex shrink-0 items-center gap-1 sm:gap-1.5 lg:gap-2">
              <button
                type="button"
                onClick={openPalette}
                title="Ir a módulo (⌘K)"
                className="inline-flex min-h-9 min-w-9 items-center justify-center gap-2 rounded-lg px-2 text-xs font-medium whitespace-nowrap text-brand-surface-foreground outline-hidden transition-colors hover:bg-studio-frame-elevated focus-visible:ring-2 focus-visible:ring-brand-cyan lg:border lg:border-border lg:bg-secondary/45 lg:px-3 lg:text-muted-foreground lg:hover:border-primary/40 lg:hover:bg-card lg:hover:text-foreground lg:focus-visible:ring-ring"
              >
                <Search
                  className="size-4 shrink-0 text-brand-cyan lg:size-3.5 lg:text-primary"
                  strokeWidth={2}
                  aria-hidden="true"
                />
                <span className="sr-only lg:not-sr-only">Ir a módulo</span>
                <kbd
                  aria-hidden="true"
                  className="hidden rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground after:content-['⌘K'] xl:inline"
                />
              </button>
              <Link
                href="/admin/notificaciones"
                prefetch={false}
                title="Notificaciones"
                data-testid="admin-topbar-notifications-link"
                className="relative inline-flex min-h-9 min-w-9 items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold whitespace-nowrap text-brand-surface-foreground outline-hidden transition-colors hover:bg-studio-frame-elevated focus-visible:ring-2 focus-visible:ring-brand-cyan lg:border lg:border-border/80 lg:bg-card lg:text-foreground lg:hover:border-primary/40 lg:hover:bg-secondary lg:focus-visible:ring-ring"
              >
                <Bell
                  className="size-4 shrink-0 text-brand-cyan lg:text-primary"
                  aria-hidden="true"
                />
                <span className="sr-only">Notificaciones</span>
                {unreadNotificationsCount > 0 ? (
                  <span className="rounded-full bg-brand-cyan px-1.5 py-0.5 font-mono text-[10px] leading-none font-bold text-brand-cyan-foreground tabular-nums lg:bg-primary lg:text-primary-foreground">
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
                className="relative inline-flex min-h-9 min-w-9 items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold whitespace-nowrap text-brand-surface-foreground outline-hidden transition-colors hover:bg-studio-frame-elevated focus-visible:ring-2 focus-visible:ring-brand-cyan lg:border lg:border-border/80 lg:bg-card lg:text-foreground lg:hover:border-primary/40 lg:hover:bg-secondary lg:focus-visible:ring-ring"
              >
                <HelpCircle
                  className="size-4 shrink-0 text-brand-cyan lg:text-primary"
                  aria-hidden="true"
                />
                <span className="hidden xl:inline">Ayuda</span>
                {unreadReleaseNotesCount > 0 ? (
                  <span
                    aria-hidden="true"
                    className="size-2 rounded-full bg-brand-cyan lg:bg-primary"
                  />
                ) : null}
              </button>
              <Link
                href="/"
                target="_blank"
                rel="noopener noreferrer"
                title="Ver tienda (se abre en una nueva pestaña)"
                className="hidden min-h-9 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap text-muted-foreground outline-hidden transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring lg:inline-flex"
              >
                <ExternalLink className="size-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
                <span className="sr-only xl:not-sr-only">Ver tienda</span>
                <span className="sr-only"> (se abre en una nueva pestaña)</span>
              </Link>
              <button
                ref={toggleButtonRef}
                type="button"
                aria-label="Menú de secciones"
                aria-expanded={mobileOpen}
                aria-controls={mobileOpen ? "admin-mobile-menu" : undefined}
                onClick={() => setMobileOpen((open) => !open)}
                className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg text-brand-surface-foreground outline-hidden transition-colors hover:bg-studio-frame-elevated focus-visible:ring-2 focus-visible:ring-brand-cyan lg:hidden"
              >
                <Menu className="size-5 shrink-0" strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
          </div>
        </header>

        {/* Full-Height Mobile/Tablet Slide-In Drawer (preserves #admin-mobile-menu + div backdrop) */}
        {mobileOpen ? (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <aside
              id="admin-mobile-menu"
              aria-label="Menú móvil de navegación"
              className="relative flex h-full w-72 max-w-[85vw] flex-col overflow-hidden border-r border-studio-frame-border bg-studio-frame text-brand-surface-foreground shadow-2xl"
            >
              <SidebarAmbientGlow />
              <div className="relative z-10 flex h-13 shrink-0 items-center justify-between gap-2 border-b border-studio-frame-border/70 px-4 short-landscape:h-11">
                <Link
                  href="/admin"
                  prefetch={false}
                  onClick={() => closeMobile(false)}
                  className="rounded-lg outline-hidden focus-visible:ring-2 focus-visible:ring-brand-cyan"
                >
                  <BrandWordmark variant="on-dark" size={26} subtitle="Panel admin" />
                </Link>
                <button
                  type="button"
                  onClick={() => closeMobile(true)}
                  aria-label="Cerrar menú"
                  aria-expanded={true}
                  aria-controls="admin-mobile-menu"
                  className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg text-brand-surface-foreground outline-hidden transition-colors hover:bg-studio-frame-elevated focus-visible:ring-2 focus-visible:ring-brand-cyan"
                >
                  <X className="size-5" strokeWidth={2} aria-hidden="true" />
                </button>
              </div>
              <div className="relative z-10 border-b border-studio-frame-border/65 px-3 py-2.5 short-landscape:hidden">
                <button
                  type="button"
                  onClick={openPalette}
                  className="flex min-h-9 w-full items-center justify-between gap-2 rounded-lg border border-studio-frame-border/80 bg-studio-frame-elevated/75 px-2.5 text-left text-xs font-medium text-brand-surface-muted outline-hidden transition-colors hover:border-brand-cyan/50 hover:text-brand-surface-foreground focus-visible:ring-2 focus-visible:ring-brand-cyan"
                >
                  <span className="flex items-center gap-2 truncate">
                    <Search
                      className="size-3.5 shrink-0 text-brand-cyan"
                      strokeWidth={2.1}
                      aria-hidden="true"
                    />
                    <span>Buscar módulo…</span>
                  </span>
                </button>
              </div>
              <nav
                aria-label="Secciones administrativas móvil"
                className="relative z-10 flex-1 overflow-y-auto overscroll-contain"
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
              <div className="relative z-10 border-t border-studio-frame-border/65 px-3 py-2 short-landscape:py-1">
                <Link
                  href="/"
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => closeMobile(false)}
                  className="flex min-h-9 w-full items-center gap-2 rounded-lg px-2.5 text-xs font-medium text-brand-surface-muted outline-hidden transition-colors hover:bg-studio-frame-elevated hover:text-brand-surface-foreground focus-visible:ring-2 focus-visible:ring-brand-cyan"
                >
                  <ExternalLink className="size-3.5 shrink-0 text-brand-cyan" aria-hidden="true" />
                  <span>Ver tienda pública</span>
                  <span className="sr-only"> (se abre en una nueva pestaña)</span>
                </Link>
              </div>
              <SidebarUserFooter
                items={items}
                maskedEmail={maskedEmail}
                roleLabel={roleLabel}
                ring={ring}
                signOutSlot={signOutSlot}
                onNavigate={() => closeMobile(false)}
              />
            </aside>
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
          className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-5 outline-hidden sm:px-6 sm:py-6 lg:px-8 lg:py-7"
        >
          <Suspense fallback={null}>
            <ActiveAdminHubNav
              items={items}
              unreadNotificationsCount={unreadNotificationsCount}
              unreadReleaseNotesCount={unreadReleaseNotesCount}
            />
          </Suspense>
          {children}
        </main>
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
