"use client";

import { adminRing, type AdminRoleValue } from "@mundonettech/core";
import { ShieldCheck, SlidersHorizontal, UserPlus } from "lucide-react";
import { useMemo, useState } from "react";

import { AdministratorEditor, InviteAdministratorForm } from "@/components/admin/admin-user-forms";
import {
  AdminDataTable,
  AdminSlideOver,
  AdminStatusBadge,
  type AdminDataTableColumn,
  type AdminDataTableRow,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";

export interface SerializedAdminUserRow {
  readonly id: string;
  readonly displayName: string;
  readonly maskedEmail: string;
  readonly role: AdminRoleValue;
  readonly roleLabel: string;
  readonly status: "INVITED" | "ACTIVE" | "SUSPENDED";
  readonly statusLabel: string;
  readonly canReactivate: boolean;
  readonly canManage: boolean;
  readonly readOnlyReason: string | null;
  readonly mfaEnrolledLabel: string;
  readonly lastSignInLabel: string;
}

const columns: readonly AdminDataTableColumn[] = [
  { key: "user", header: "Administrador", sortable: true, hideOnMobile: true },
  { key: "role", header: "Rol y anillo", sortable: true },
  { key: "status", header: "Estado", sortable: true, hideOnMobile: true },
  { key: "security", header: "MFA y acceso" },
  { key: "actions", header: "Gestión", align: "right", hideOnMobile: true },
];

export function AdminUsersInviteTrigger({
  actorRole,
  labels,
}: {
  readonly actorRole: AdminRoleValue;
  readonly labels: Record<AdminRoleValue, string>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        size="sm"
        data-testid="admin-user-invite-open"
        onClick={() => setOpen(true)}
      >
        <UserPlus className="size-4" aria-hidden="true" />
        <span>Invitar administrador</span>
      </Button>
      <AdminSlideOver
        open={open}
        onClose={() => setOpen(false)}
        width="lg"
        eyebrow="Gobierno de accesos"
        title="Invitar un administrador"
        subtitle="La persona invitada recibirá acceso acotado a su anillo y deberá activar MFA TOTP en su primer ingreso."
        testId="admin-user-invite-drawer"
        closeLabel="Cerrar invitación de administrador"
      >
        <InviteAdministratorForm actorRole={actorRole} labels={labels} />
      </AdminSlideOver>
    </>
  );
}

export function AdminUsersWorkspace({
  users,
  actorRole,
  labels,
}: {
  readonly users: readonly SerializedAdminUserRow[];
  readonly actorRole: AdminRoleValue;
  readonly labels: Record<AdminRoleValue, string>;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedUser = useMemo(
    () => (selectedId ? (users.find((item) => item.id === selectedId) ?? null) : null),
    [selectedId, users],
  );

  const rows: readonly AdminDataTableRow[] = useMemo(
    () =>
      users.map((user) => {
        const ring = adminRing(user.role);
        const manageButton = user.canManage ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid={`admin-user-manage-${user.id}`}
            onClick={() => setSelectedId(user.id)}
          >
            <SlidersHorizontal className="size-3.5" aria-hidden="true" />
            <span>Gestionar</span>
          </Button>
        ) : (
          <span className="text-xs text-muted-foreground">
            {user.readOnlyReason ?? "Solo lectura"}
          </span>
        );

        return {
          id: user.id,
          testId: `admin-user-row-${user.id}`,
          cells: {
            user: (
              <div className="min-w-0">
                <p className="font-semibold text-foreground">{user.displayName}</p>
                <p className="font-mono text-xs break-all text-muted-foreground">
                  {user.maskedEmail}
                </p>
              </div>
            ),
            role: (
              <div className="space-y-0.5">
                <p className="font-medium text-foreground">{user.roleLabel}</p>
                <p className="text-xs text-muted-foreground">Anillo {ring}</p>
              </div>
            ),
            status: <AdminStatusBadge status={user.status} label={user.statusLabel} dot />,
            security: (
              <div className="space-y-0.5 text-xs text-muted-foreground">
                <p className="inline-flex items-center gap-1 font-medium text-foreground">
                  <ShieldCheck className="size-3.5 text-primary" aria-hidden="true" />
                  <span>{user.mfaEnrolledLabel}</span>
                </p>
                <p>{user.lastSignInLabel}</p>
              </div>
            ),
            actions: manageButton,
          },
          sortValues: {
            user: user.displayName,
            role: `${ring}-${user.roleLabel}`,
            status: user.statusLabel,
          },
          mobileTitle: user.displayName,
          mobileSubtitle: user.maskedEmail,
          mobileBadge: <AdminStatusBadge status={user.status} label={user.statusLabel} dot />,
          mobileFooter: (
            <div className="flex flex-wrap items-center justify-between gap-2">
              {user.canManage ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid={`admin-user-manage-mobile-${user.id}`}
                  onClick={() => setSelectedId(user.id)}
                >
                  <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                  <span>Gestionar cuenta</span>
                </Button>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {user.readOnlyReason ?? "Solo lectura"}
                </p>
              )}
            </div>
          ),
        };
      }),
    [users],
  );

  return (
    <>
      <AdminDataTable
        caption="Administradores registrados con rol, anillo y estado de seguridad"
        ariaLabel="Tabla de usuarios administrativos"
        columns={columns}
        rows={rows}
        minWidthClass="min-w-[820px]"
      />

      <AdminSlideOver
        open={selectedUser !== null}
        onClose={() => setSelectedId(null)}
        width="md"
        eyebrow="Control de rol y estado"
        title={selectedUser ? selectedUser.displayName : ""}
        subtitle={
          selectedUser
            ? `${selectedUser.maskedEmail} · ${selectedUser.roleLabel} (Anillo ${adminRing(selectedUser.role)})`
            : undefined
        }
        badge={
          selectedUser ? (
            <AdminStatusBadge status={selectedUser.status} label={selectedUser.statusLabel} dot />
          ) : undefined
        }
        testId="admin-user-edit-drawer"
        closeLabel="Cerrar gestión de administrador"
      >
        {selectedUser ? (
          <div className="space-y-5">
            <dl className="grid grid-cols-2 gap-3 rounded-xl border border-border/80 bg-secondary/35 p-4 text-xs">
              <div>
                <dt className="font-medium text-muted-foreground">Segundo factor (MFA)</dt>
                <dd className="mt-1 font-semibold text-foreground">
                  {selectedUser.mfaEnrolledLabel}
                </dd>
              </div>
              <div>
                <dt className="font-medium text-muted-foreground">Último acceso</dt>
                <dd className="mt-1 font-semibold text-foreground">
                  {selectedUser.lastSignInLabel}
                </dd>
              </div>
            </dl>
            <AdministratorEditor
              key={selectedUser.id}
              target={{
                id: selectedUser.id,
                role: selectedUser.role,
                status: selectedUser.status,
                canReactivate: selectedUser.canReactivate,
              }}
              actorRole={actorRole}
              labels={labels}
            />
          </div>
        ) : null}
      </AdminSlideOver>
    </>
  );
}
