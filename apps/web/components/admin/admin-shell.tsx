import { adminNavigation, adminRing, maskEmail, type AdminRoleValue } from "@mundonettech/core";
import type { AdminUser } from "@mundonettech/db";
import { LogOut } from "lucide-react";
import type { ReactNode } from "react";

import { AdminShellClient } from "@/components/admin/admin-nav";
import { signOutAdminAction } from "@/lib/actions/admin-auth";
import { roleLabels } from "@/lib/admin-presenters";

export function AdminShell({
  profile,
  unreadNotificationsCount = 0,
  unreadReleaseNotesCount = 0,
  children,
}: {
  profile: Omit<AdminUser, "role"> & { role: AdminRoleValue };
  unreadNotificationsCount?: number;
  unreadReleaseNotesCount?: number;
  children: ReactNode;
}) {
  const signOutSlot = (
    <form action={signOutAdminAction} className="w-full">
      <button
        type="submit"
        className="flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-destructive outline-hidden transition-colors hover:bg-destructive/10 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <LogOut className="size-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
        <span>Cerrar sesión</span>
      </button>
    </form>
  );

  return (
    <>
      <a
        href="#admin-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:rounded-md focus:border focus:border-input focus:bg-background focus:px-4 focus:py-2.5 focus:text-sm focus:font-medium focus:text-foreground focus:shadow-md focus:ring-2 focus:ring-ring focus:outline-hidden"
      >
        Saltar al contenido
      </a>
      <AdminShellClient
        items={adminNavigation(profile.role)}
        role={profile.role}
        maskedEmail={maskEmail(profile.email)}
        roleLabel={roleLabels[profile.role]}
        ring={adminRing(profile.role)}
        unreadNotificationsCount={unreadNotificationsCount}
        unreadReleaseNotesCount={unreadReleaseNotesCount}
        signOutSlot={signOutSlot}
      >
        {children}
      </AdminShellClient>
    </>
  );
}
