import { AdminHelpService, OperationsService } from "@mundonettech/db";
import { Suspense, type ReactNode } from "react";

import { AdminShell } from "@/components/admin/admin-shell";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

async function ProtectedAdminContent({ children }: Readonly<{ children: ReactNode }>) {
  const session = await requireAdminPage();
  const db = getDatabase();
  const [unreadNotificationsCount, unreadReleaseNotesCount] = await Promise.all([
    new OperationsService(db)
      .countUnreadNotificationsForRole(session.profile.id, session.profile.role)
      .catch(() => 0),
    new AdminHelpService(db)
      .countUnreadReleaseNotesForRole(session.profile.id, session.profile.role)
      .catch(() => 0),
  ]);
  return (
    <AdminShell
      profile={session.profile}
      unreadNotificationsCount={unreadNotificationsCount}
      unreadReleaseNotesCount={unreadReleaseNotesCount}
    >
      {children}
    </AdminShell>
  );
}

export default function ProtectedAdminLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <Suspense
      fallback={
        <main className="mnt-obsidian-frame flex min-h-screen items-center justify-center bg-studio-frame px-6 text-brand-surface-foreground">
          <p role="status" className="text-sm text-brand-surface-muted">
            Cargando panel administrativo…
          </p>
        </main>
      }
    >
      <ProtectedAdminContent>{children}</ProtectedAdminContent>
    </Suspense>
  );
}
