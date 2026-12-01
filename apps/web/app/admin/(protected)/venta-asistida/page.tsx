import { formatCopCents, hasAdminPermission, maskEmail, maskName } from "@mundonettech/core";
import { CartService } from "@mundonettech/db";
import Link from "next/link";

import { AssistedSaleCreateForm } from "@/components/admin/assisted-sale-forms";
import { CmsStepUp } from "@/components/admin/cms-step-up";
import {
  AdminCard,
  AdminDataTable,
  AdminEmptyState,
  AdminFilterBar,
  AdminKpiCard,
  AdminPageHeader,
  AdminStatusBadge,
  type AdminDataTableColumn,
  type AdminDataTableRow,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { single } from "@/lib/admin-search-params";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Venta asistida" };

const statuses = ["ACTIVE", "CONVERTED", "CANCELLED", "EXPIRED"] as const;
const statusLabels = {
  ACTIVE: "Activa",
  CONVERTED: "Convertida",
  CANCELLED: "Cancelada",
  EXPIRED: "Expirada",
} as const;
const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});
const numberFormatter = new Intl.NumberFormat("es-CO");

const columns: readonly AdminDataTableColumn[] = [
  { key: "sale", header: "Venta", sortable: true, hideOnMobile: true },
  { key: "participants", header: "Cliente y asesor", sortable: true, hideOnMobile: true },
  { key: "status", header: "Estado", sortable: true, hideOnMobile: true },
  { key: "validity", header: "Enlace y vigencia", sortable: true },
  { key: "items", header: "Líneas", align: "right", sortable: true, mono: true },
  { key: "total", header: "Total", align: "right", sortable: true, mono: true },
];

export default async function AssistedSalesPage({
  searchParams,
}: PageProps<"/admin/venta-asistida">) {
  const session = await requireAdminPage("sales:read");
  const query = await searchParams;
  const rawEstado = single(query.estado) ?? "";
  const status = (statuses as readonly string[]).includes(rawEstado)
    ? (rawEstado as (typeof statuses)[number])
    : undefined;
  const rawPagina = single(query.pagina)?.trim() ?? "";
  const parsedPage = /^[1-9]\d*$/.test(rawPagina) ? Number.parseInt(rawPagina, 10) : 1;
  const requestedPage = Math.max(
    1,
    Math.min(10_000, Number.isSafeInteger(parsedPage) ? parsedPage : 1),
  );
  const db = getDatabase();
  const result = await new CartService(db).listAssisted({
    page: requestedPage,
    pageSize: 20,
    ...(status ? { status } : {}),
  });
  const now = result.evaluatedAt;
  const canWrite = hasAdminPermission(session.profile.role, "sales:write");
  const href = (page: number) => {
    const params = new URLSearchParams();
    if (page > 1) params.set("pagina", String(page));
    if (status) params.set("estado", status);
    const qs = params.toString();
    return qs ? `/admin/venta-asistida?${qs}` : "/admin/venta-asistida";
  };

  const evaluatedItems = result.items.map((cart) => {
    const effectiveExpiresAt = cart.assistedClaimedAt
      ? cart.expiresAt
      : cart.assistedExpiresAt && cart.assistedExpiresAt < cart.expiresAt
        ? cart.assistedExpiresAt
        : cart.expiresAt;
    const expired =
      cart.status === "EXPIRED" || (cart.status === "ACTIVE" && effectiveExpiresAt <= now);
    const effectiveStatus = expired ? "EXPIRED" : cart.status;
    const effectiveLabel = expired ? "Expirada" : statusLabels[cart.status];
    return { cart, effectiveExpiresAt, effectiveStatus, effectiveLabel };
  });

  const activeCountOnPage = evaluatedItems.filter(
    (entry) => entry.effectiveStatus === "ACTIVE",
  ).length;
  const claimedCountOnPage = evaluatedItems.filter(
    (entry) => entry.cart.assistedClaimedAt !== null,
  ).length;
  const totalCentsOnPage = evaluatedItems.reduce(
    (sum, entry) => sum + BigInt(entry.cart.totalCents),
    0n,
  );

  const rows: AdminDataTableRow[] = evaluatedItems.map(
    ({ cart, effectiveExpiresAt, effectiveStatus, effectiveLabel }) => {
      const customerDisplay = cart.customer ? maskEmail(cart.customer.email) : "Invitado";
      const advisorDisplay = cart.assistedBy
        ? maskName(cart.assistedBy.displayName)
        : "No disponible";
      const linkStatusText = cart.assistedClaimedAt
        ? `Aceptada ${dateFormatter.format(cart.assistedClaimedAt)}`
        : cart.assistedTokenHash
          ? "Enlace emitido"
          : "Sin enlace";
      const statusBadge = <AdminStatusBadge status={effectiveStatus} label={effectiveLabel} dot />;

      return {
        id: cart.id,
        sortValues: {
          sale: cart.id,
          participants: `${customerDisplay} ${advisorDisplay}`,
          status: effectiveLabel,
          validity: effectiveExpiresAt.getTime(),
          items: cart.itemCount,
          total: BigInt(cart.totalCents),
        },
        mobileTitle: (
          <Link
            href={`/admin/venta-asistida/${cart.id}`}
            prefetch={false}
            className="font-mono text-xs break-all text-foreground underline-offset-4 hover:text-primary hover:underline"
          >
            Venta {cart.id}
          </Link>
        ),
        mobileSubtitle: `Cliente: ${customerDisplay} · Asesor: ${advisorDisplay}`,
        mobileBadge: statusBadge,
        cells: {
          sale: (
            <Link
              href={`/admin/venta-asistida/${cart.id}`}
              prefetch={false}
              className="font-mono text-xs font-semibold break-all text-foreground underline-offset-4 hover:text-primary hover:underline"
            >
              {cart.id}
            </Link>
          ),
          participants: (
            <div className="space-y-0.5 text-sm">
              <p className="font-medium text-foreground">{customerDisplay}</p>
              <p className="text-xs text-muted-foreground">Asesor: {advisorDisplay}</p>
            </div>
          ),
          status: statusBadge,
          validity: (
            <div className="space-y-0.5 text-xs text-muted-foreground">
              <p className="font-medium text-foreground">{linkStatusText}</p>
              <p>Vence: {dateFormatter.format(effectiveExpiresAt)}</p>
            </div>
          ),
          items: `${cart.itemCount}`,
          total: (
            <span className="font-bold text-foreground">{formatCopCents(cart.totalCents)}</span>
          ),
        },
      };
    },
  );

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Comercial"
        title="Venta asistida"
        description="Carritos preparados por asesores con tokens opacos, vigencia, precios vigentes y aceptación de un solo uso."
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <AdminKpiCard
          label="Total de ventas"
          value={numberFormatter.format(result.total)}
          hint={status ? `Estado: ${statusLabels[status]}` : "Todos los estados"}
          tone="primary"
        />
        <AdminKpiCard
          label="Activas / aceptadas en página"
          value={`${activeCountOnPage} / ${claimedCountOnPage}`}
          hint="Activas vigentes vs. aceptadas"
          tone="success"
        />
        <AdminKpiCard
          label="Valor total en página"
          value={formatCopCents(totalCentsOnPage)}
          hint="Suma de carritos listados"
          tone="info"
        />
      </div>

      {canWrite ? (
        <>
          <CmsStepUp session={session} />
          <AdminCard
            headingId="new-assisted"
            title="Nueva venta"
            description="Prepara un carrito asistido para un cliente registrado o invitado."
          >
            <AssistedSaleCreateForm />
          </AdminCard>
        </>
      ) : null}

      <AdminFilterBar
        action="/admin/venta-asistida"
        formKey={status ?? ""}
        clearHref={status ? "/admin/venta-asistida" : undefined}
        clearLabel="Limpiar"
        summary={
          <>
            {numberFormatter.format(result.total)} {result.total === 1 ? "venta" : "ventas"}
            {result.total > 0 ? ` · página ${result.page} de ${result.totalPages}` : ""}
          </>
        }
      >
        <div className="space-y-1.5">
          <label htmlFor="assisted-status" className="text-xs font-medium text-muted-foreground">
            Estado
          </label>
          <Select id="assisted-status" name="estado" defaultValue={status ?? ""} fullWidth={false}>
            <option value="">Todos</option>
            {statuses.map((item) => (
              <option key={item} value={item}>
                {statusLabels[item]}
              </option>
            ))}
          </Select>
        </div>
        <Button type="submit" variant="outline">
          Filtrar
        </Button>
      </AdminFilterBar>

      {rows.length > 0 ? (
        <AdminDataTable
          caption="Ventas asistidas registradas"
          ariaLabel="Ventas asistidas"
          columns={columns}
          rows={rows}
        />
      ) : (
        <AdminEmptyState
          title="No hay ventas con estos criterios"
          description="Crea una venta o cambia el filtro de estado."
        />
      )}

      {result.totalPages > 1 ? (
        <nav
          aria-label="Paginación de ventas"
          className="flex flex-wrap items-center justify-between gap-3 border-t border-border/80 pt-4"
        >
          <span className="text-sm text-muted-foreground">
            Página {result.page} de {result.totalPages}
          </span>
          <div className="flex gap-2">
            {result.page > 1 ? (
              <Button asChild variant="outline" size="sm">
                <Link href={href(result.page - 1)}>Anterior</Link>
              </Button>
            ) : null}
            {result.page < result.totalPages ? (
              <Button asChild variant="outline" size="sm">
                <Link href={href(result.page + 1)}>Siguiente</Link>
              </Button>
            ) : null}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
