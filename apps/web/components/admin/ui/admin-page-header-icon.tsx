"use client";

import { usePathname } from "next/navigation";

import { AdminModuleIcon } from "../admin-nav-icons";

function resolveAdminIconHref(pathname: string | null): string {
  if (!pathname) return "/admin";
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (normalized === "/admin") return "/admin";
  const match = /^(\/admin\/[^/]+)/.exec(normalized);
  return match?.[1] ?? "/admin";
}

export function AutoAdminPageHeaderIcon() {
  const pathname = usePathname();
  const href = resolveAdminIconHref(pathname);
  return <AdminModuleIcon href={href} className="size-5 shrink-0" />;
}
