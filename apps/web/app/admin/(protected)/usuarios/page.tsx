import { canAssignAdminRole, hasAdminPermission, isAdminRole, maskEmail } from "@mundonettech/core";
import { ShieldAlert, ShieldCheck, UserCheck, Users } from "lucide-react";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import { UserFilterForm } from "@/components/admin/governance-filter-forms";
import {
  AdminUsersInviteTrigger,
  AdminUsersWorkspace,
  type SerializedAdminUserRow,
} from "@/components/admin/governance/users-management-panel";
import { hasFilterErrors, validateUserFilters } from "@/components/admin/governance-validation";
import {
  AdminEmptyState,
  AdminKpiCard,
  AdminNoticeBanner,
  AdminPageHeader,
  AdminPagination,
} from "@/components/admin/ui";
import { roleLabels } from "@/lib/admin-presenters";
import { single } from "@/lib/admin-search-params";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Usuarios administrativos" };
const pageSize = 20;
const maxPage = 10_000;
const numberFormatter = new Intl.NumberFormat("es-CO");
const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
});

function pageHref(params: Record<string, string>, page: number): string {
  const query = new URLSearchParams(params);
  query.set("page", String(page));
  return `/admin/usuarios?${query.toString()}`;
}

export default async function AdministratorsPage({ searchParams }: PageProps<"/admin/usuarios">) {
  const session = await requireAdminPage("users:read");
  const params = await searchParams;
  const initialFilters = {
    q: (single(params.q) ?? "").trim(),
    role: (single(params.role) ?? "").trim().toUpperCase(),
    status: (single(params.status) ?? "").trim().toUpperCase(),
  };
  const roles = Object.entries(roleLabels).map(([value, label]) => ({ value, label }));
  const filterErrors = validateUserFilters(
    initialFilters,
    roles.map((role) => role.value),
  );
  const invalidQuery = hasFilterErrors(filterErrors);
  const q = filterErrors.q ? "" : initialFilters.q;
  const role =
    !filterErrors.role && initialFilters.role && isAdminRole(initialFilters.role)
      ? initialFilters.role
      : undefined;
  const status = (
    !filterErrors.status && ["INVITED", "ACTIVE", "SUSPENDED"].includes(initialFilters.status)
      ? initialFilters.status
      : undefined
  ) as "INVITED" | "ACTIVE" | "SUSPENDED" | undefined;
  const rawPage = single(params.page)?.trim() ?? "";
  const parsedPage = /^[1-9]\d*$/.test(rawPage) ? Number.parseInt(rawPage, 10) : 1;
  const requestedPage = Math.max(
    1,
    Math.min(maxPage, Number.isSafeInteger(parsedPage) ? parsedPage : maxPage),
  );
  const where = {
    deletedAt: null,
    ...(role ? { role } : {}),
    ...(status ? { status } : {}),
    ...(q
      ? {
          OR: [
            { email: { contains: q, mode: "insensitive" as const } },
            { displayName: { contains: q, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };
  const db = getDatabase();
  const [total, statusGroups] = await Promise.all([
    invalidQuery ? Promise.resolve(0) : db.adminUser.count({ where }),
    db.adminUser.groupBy({
      by: ["status"],
      where: { deletedAt: null },
      _count: { _all: true },
    }),
  ]);
  const countsByStatus = new Map(statusGroups.map((entry) => [entry.status, entry._count._all]));
  const activeTotal = countsByStatus.get("ACTIVE") ?? 0;
  const invitedTotal = countsByStatus.get("INVITED") ?? 0;
  const suspendedTotal = countsByStatus.get("SUSPENDED") ?? 0;
  const grandTotal = activeTotal + invitedTotal + suspendedTotal;

  const totalPages = Math.max(1, Math.min(maxPage, Math.ceil(total / pageSize)));
  const page = Math.min(requestedPage, totalPages);
  const users = invalidQuery
    ? []
    : await db.adminUser.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
  const suspendedWithoutActivityIds = users
    .filter((user) => user.status === "SUSPENDED" && !user.mfaEnrolledAt && !user.lastSignInAt)
    .map((user) => user.id);
  const priorAcceptedLogs =
    suspendedWithoutActivityIds.length > 0
      ? await db.adminActionLog.findMany({
          where: {
            targetAdminUserId: { in: suspendedWithoutActivityIds },
            action: { in: ["ADMIN_INVITATION_ACCEPTED", "ADMIN_BOOTSTRAPPED"] },
          },
          select: { targetAdminUserId: true },
          distinct: ["targetAdminUserId"],
        })
      : [];
  const activatedSuspendedIds = new Set(
    priorAcceptedLogs.map((entry) => entry.targetAdminUserId).filter(Boolean),
  );
  const filters: Record<string, string> = {
    ...(q ? { q } : {}),
    ...(role ? { role } : {}),
    ...(status ? { status } : {}),
  };
  const canWrite = hasAdminPermission(session.profile.role, "users:write");

  const serializedUsers: SerializedAdminUserRow[] = users.map((user) => {
    const statusLabel =
      user.status === "ACTIVE" ? "Activo" : user.status === "INVITED" ? "Invitado" : "Suspendido";
    const isSelf = user.id === session.profile.id;
    const canAssign = canAssignAdminRole(session.profile.role, user.role);
    const canManage = canWrite && !isSelf && canAssign;
    const readOnlyReason = !canWrite
      ? "Solo lectura: tu rol no permite modificar cuentas administrativas."
      : isSelf
        ? "Tu propia cuenta requiere otro superadministrador."
        : !canAssign
          ? "Solo lectura: tu rol no permite administrar una cuenta de este anillo."
          : null;
    return {
      id: user.id,
      displayName: user.displayName,
      maskedEmail: maskEmail(user.email),
      role: user.role,
      roleLabel: roleLabels[user.role],
      status: user.status,
      statusLabel,
      canReactivate:
        user.status !== "SUSPENDED" ||
        Boolean(user.mfaEnrolledAt || user.lastSignInAt || activatedSuspendedIds.has(user.id)),
      canManage,
      readOnlyReason,
      mfaEnrolledLabel: user.mfaEnrolledAt ? "MFA TOTP activo" : "MFA pendiente",
      lastSignInLabel: user.lastSignInAt
        ? `Último acceso ${dateFormatter.format(user.lastSignInAt)}`
        : "Sin acceso registrado",
    };
  });

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Gobierno de accesos"
        title="Usuarios administrativos"
        description="Invitaciones, roles y estados protegidos por anillos y MFA reciente."
        actions={
          canWrite ? (
            <AdminUsersInviteTrigger actorRole={session.profile.role} labels={roleLabels} />
          ) : undefined
        }
      />

      <section
        aria-label="Resumen de usuarios administrativos"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <AdminKpiCard
          variant="hero"
          label="Total administradores"
          value={numberFormatter.format(grandTotal)}
          hint="Cuentas vigentes en los 3 anillos RBAC"
          icon={<Users className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Activos"
          value={numberFormatter.format(activeTotal)}
          tone="success"
          hint="Operando con acceso y MFA obligatorio"
          icon={<UserCheck className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Invitados pendientes"
          value={numberFormatter.format(invitedTotal)}
          tone={invitedTotal > 0 ? "info" : "neutral"}
          hint="A la espera de activar su primer factor"
          icon={<ShieldCheck className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Suspendidos"
          value={numberFormatter.format(suspendedTotal)}
          tone={suspendedTotal > 0 ? "warning" : "neutral"}
          hint="Autenticación bloqueada y sesiones revocadas"
          icon={<ShieldAlert className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
      </section>

      {canWrite ? (
        <CmsStepUp session={session} />
      ) : (
        <AdminNoticeBanner tone="neutral">
          Vista de solo lectura: tu rol permite consultar administradores, pero no invitar ni
          modificar cuentas.
        </AdminNoticeBanner>
      )}

      <UserFilterForm
        key={`${initialFilters.q}|${initialFilters.role}|${initialFilters.status}`}
        initialValues={initialFilters}
        roles={roles}
      />

      {invalidQuery ? (
        <AdminEmptyState
          title="Revisa los filtros"
          description="Corrige los campos señalados para consultar usuarios administrativos."
        />
      ) : serializedUsers.length ? (
        <AdminUsersWorkspace
          users={serializedUsers}
          actorRole={session.profile.role}
          labels={roleLabels}
        />
      ) : (
        <AdminEmptyState
          title="No hay resultados"
          description="Cambia los filtros o invita al primer administrador autorizado."
        />
      )}

      {!invalidQuery ? (
        <AdminPagination
          ariaLabel="Paginación de usuarios administrativos"
          page={page}
          totalPages={totalPages}
          total={total}
          itemLabelSingular="registro"
          itemLabelPlural="registros"
          previousHref={page > 1 ? pageHref(filters, page - 1) : undefined}
          nextHref={page < totalPages ? pageHref(filters, page + 1) : undefined}
        />
      ) : null}
    </div>
  );
}
