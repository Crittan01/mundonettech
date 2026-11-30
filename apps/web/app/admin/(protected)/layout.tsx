import { AdminHelpService, OperationsService } from "@mundonettech/db";
import type { ReactNode } from "react";

import { AdminShell } from "@/components/admin/admin-shell";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export default async function ProtectedAdminLayout({ children }: { children: ReactNode }) {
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
