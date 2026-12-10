import { formatCopCents, hasAdminPermission, maskEmail } from "@mundonettech/core";
import { CartNotFoundError, CartService } from "@mundonettech/db";
import { Link2, Percent, ShoppingBag, Wallet } from "lucide-react";
import { notFound } from "next/navigation";
import { z } from "zod";

import {
  AssistedAddBundleForm,
  AssistedAddVariantForm,
  AssistedCancelForm,
  AssistedClearForm,
  AssistedCouponForm,
  AssistedIssueLinkForm,
  AssistedQuantityForm,
  AssistedRemoveItemForm,
} from "@/components/admin/assisted-sale-forms";
import { CmsStepUp } from "@/components/admin/cms-step-up";
import {
  AdminCard,
  AdminEmptyState,
  AdminKpiCard,
  AdminNoticeBanner,
  AdminPageHeader,
  AdminStatusBadge,
  AdminTabs,
} from "@/components/admin/ui";
import { getDatabaseClock } from "@/lib/database-clock";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = {
  title: "Detalle de venta asistida",
  robots: { index: false, follow: false },
};

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});
const statusLabels = {
  ACTIVE: "Expirada",
  CONVERTED: "Convertida",
  CANCELLED: "Cancelada",
  EXPIRED: "Expirada",
} as const;

export default async function AssistedSaleDetailPage({
  params,
  searchParams,
}: PageProps<"/admin/venta-asistida/[id]">) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const session = await requireAdminPage("sales:read");
  if (!z.string().uuid().safeParse(id).success) notFound();
  const db = getDatabase();
  const cart = await new CartService(db).getById(id).catch((error: unknown) => {
    if (error instanceof CartNotFoundError) return null;
    throw error;
  });
  if (!cart || cart.kind !== "ASSISTED") notFound();
  const [now, record] = await Promise.all([
    getDatabaseClock(db),
    db.cart.findUnique({
      where: { id },
      select: {
        assistedClaimedAt: true,
        assistedTokenHash: true,
        customer: { select: { email: true } },
      },
    }),
  ]);
  if (!record) notFound();
  const canWrite = hasAdminPermission(session.profile.role, "sales:write");
  const cartExpiresAt = new Date(cart.expiresAt);
  const assistedExpiresAt = cart.assistedExpiresAt ? new Date(cart.assistedExpiresAt) : null;
  const effectiveExpiresAt =
    assistedExpiresAt && assistedExpiresAt.getTime() < cartExpiresAt.getTime()
      ? assistedExpiresAt
      : cartExpiresAt;
  const active = cart.status === "ACTIVE" && effectiveExpiresAt > now && !record.assistedClaimedAt;
  const manageable = canWrite && active;

  const badgeStatus = record.assistedClaimedAt
    ? "CONVERTED"
    : active
      ? "ACTIVE"
      : cart.status === "ACTIVE"
        ? "EXPIRED"
        : cart.status;
  const badgeLabel = record.assistedClaimedAt
    ? `Aceptada ${dateFormatter.format(record.assistedClaimedAt)}`
    : active
      ? "En preparación"
      : statusLabels[cart.status];

  const totalDiscountCents =
    BigInt(cart.wholesaleDiscountCents) +
    BigInt(cart.bundleDiscountCents) +
    BigInt(cart.couponDiscountCents);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Venta asistida"
        title={
          <>
            Venta <span className="font-mono text-xl break-all">{cart.id}</span>
          </>
        }
        backHref="/admin/venta-asistida"
        backLabel="Volver a venta asistida"
        badge={<AdminStatusBadge status={badgeStatus} label={badgeLabel} dot />}
        description={`Cliente: ${record.customer ? maskEmail(record.customer.email) : "Invitado"}`}
        meta={`Vigencia: ${dateFormatter.format(effectiveExpiresAt)} · Última validación: ${dateFormatter.format(new Date(cart.revalidatedAt))}`}
      />

      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <AdminKpiCard
          variant="hero"
          label="Total actual"
          value={formatCopCents(cart.totalCents)}
          hint={`Subtotal ${formatCopCents(cart.subtotalCents)}`}
          tone="primary"
          icon={<Wallet className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Líneas en carrito"
          value={cart.items.length}
          hint={cart.canContinue ? "Lista para emitir enlace" : "Con alertas por resolver"}
          tone={cart.items.length > 0 && cart.canContinue ? "success" : "warning"}
          icon={<ShoppingBag className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Descuentos aplicados"
          value={formatCopCents(totalDiscountCents)}
          hint={cart.coupon ? `Cupón ${cart.coupon.code}` : "Mayorista y paquetes"}
          tone={totalDiscountCents > 0n ? "success" : "neutral"}
          icon={<Percent className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Estado del enlace"
          value={
            record.assistedClaimedAt
              ? "Aceptado"
              : record.assistedTokenHash
                ? "Emitido"
                : "Sin emitir"
          }
          hint={dateFormatter.format(effectiveExpiresAt)}
          tone={
            record.assistedClaimedAt ? "success" : record.assistedTokenHash ? "info" : "neutral"
          }
          icon={<Link2 className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
      </div>

      {query.creado === "1" ? (
        <AdminNoticeBanner tone="success" role="status">
          Venta creada. Añade productos, valida el total y emite el enlace cuando esté lista.
        </AdminNoticeBanner>
      ) : null}

      {canWrite ? <CmsStepUp session={session} /> : null}

      <AdminTabs
        ariaLabel="Gestión de la venta asistida"
        defaultTabId={query.creado === "1" ? "productos" : "cobro"}
        tabs={[
          {
            id: "productos",
            label: "Productos y cantidades",
            badge: cart.items.length,
            content: (
              <div className="space-y-6">
                <AdminCard
                  id="productos"
                  headingId="assisted-lines"
                  title="Productos"
                  actions={
                    manageable && cart.items.length ? <AssistedClearForm cartId={id} /> : undefined
                  }
                >
                  <div className="space-y-4">
                    {cart.items.length ? (
                      cart.items.map((line, index) => {
                        const firstBundle =
                          line.bundle &&
                          cart.items.findIndex((item) => item.bundle?.id === line.bundle?.id) ===
                            index;
                        return (
                          <article
                            key={line.id}
                            className="rounded-xl border border-border bg-secondary/35 p-4 sm:p-5"
                          >
                            {firstBundle && line.bundle ? (
                              <div className="mb-4 flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
                                <h3 className="font-semibold text-foreground">
                                  {line.bundle.name}
                                </h3>
                                {manageable ? (
                                  <div className="flex flex-wrap items-end gap-2">
                                    <AssistedQuantityForm
                                      cartId={id}
                                      itemId={line.id}
                                      bundleId={line.bundle.id}
                                      quantity={line.bundle.quantity}
                                      itemLabel={line.bundle.name}
                                    />
                                    <AssistedRemoveItemForm
                                      cartId={id}
                                      itemId={line.id}
                                      itemLabel={line.bundle.name}
                                    />
                                  </div>
                                ) : null}
                              </div>
                            ) : null}
                            <div className="grid min-w-0 gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
                              <div className="min-w-0">
                                {firstBundle && line.bundle ? (
                                  <h4 className="font-medium text-foreground">
                                    {line.productName}
                                  </h4>
                                ) : (
                                  <h3 className="font-medium text-foreground">
                                    {line.productName}
                                  </h3>
                                )}
                                <p className="mt-1 font-mono text-xs break-all text-muted-foreground">
                                  {line.sku} · {line.available} disponibles
                                </p>
                                <p className="mt-2 text-sm text-foreground">
                                  {line.quantity} × {formatCopCents(line.unitPriceCents)}
                                </p>
                                {BigInt(line.wholesaleDiscountCents) > 0n ? (
                                  <p className="text-sm text-success">
                                    Mayorista: −{formatCopCents(line.wholesaleDiscountCents)}
                                  </p>
                                ) : null}
                                {BigInt(line.bundleDiscountCents) > 0n ? (
                                  <p className="text-sm text-success">
                                    Paquete: −{formatCopCents(line.bundleDiscountCents)}
                                  </p>
                                ) : null}
                                {BigInt(line.couponDiscountCents) > 0n ? (
                                  <p className="text-sm text-success">
                                    Cupón: −{formatCopCents(line.couponDiscountCents)}
                                  </p>
                                ) : null}
                              </div>
                              <div className="sm:text-right">
                                <p className="font-mono font-bold text-foreground tabular-nums">
                                  {formatCopCents(line.lineTotalCents)}
                                </p>
                                {manageable && !line.bundle ? (
                                  <div className="mt-3 grid gap-2">
                                    <AssistedQuantityForm
                                      cartId={id}
                                      itemId={line.id}
                                      quantity={line.quantity}
                                      itemLabel={line.productName}
                                    />
                                    <AssistedRemoveItemForm
                                      cartId={id}
                                      itemId={line.id}
                                      itemLabel={line.productName}
                                    />
                                  </div>
                                ) : null}
                              </div>
                            </div>
                          </article>
                        );
                      })
                    ) : (
                      <AdminEmptyState
                        title="La venta está vacía"
                        description="Añade una variante o paquete antes de emitir el enlace."
                      />
                    )}
                  </div>
                </AdminCard>

                {manageable ? (
                  <div className="grid gap-4 lg:grid-cols-2">
                    <AdminCard title="Añadir variante">
                      <AssistedAddVariantForm cartId={id} />
                    </AdminCard>
                    <AdminCard title="Añadir paquete">
                      <AssistedAddBundleForm cartId={id} />
                    </AdminCard>
                  </div>
                ) : null}
              </div>
            ),
          },
          {
            id: "cobro",
            label: "Resumen, cupón y enlace",
            content: (
              <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
                <AdminCard title="Resumen" className="space-y-4">
                  <dl className="space-y-2 text-sm">
                    <div className="flex min-w-0 flex-wrap justify-between gap-2">
                      <dt className="text-muted-foreground">Subtotal</dt>
                      <dd className="font-mono tabular-nums">
                        {formatCopCents(cart.subtotalCents)}
                      </dd>
                    </div>
                    {BigInt(cart.wholesaleDiscountCents) > 0n ? (
                      <div className="flex min-w-0 flex-wrap justify-between gap-2 text-success">
                        <dt>Mayorista</dt>
                        <dd className="font-mono tabular-nums">
                          −{formatCopCents(cart.wholesaleDiscountCents)}
                        </dd>
                      </div>
                    ) : null}
                    {BigInt(cart.bundleDiscountCents) > 0n ? (
                      <div className="flex min-w-0 flex-wrap justify-between gap-2 text-success">
                        <dt>Paquetes</dt>
                        <dd className="font-mono tabular-nums">
                          −{formatCopCents(cart.bundleDiscountCents)}
                        </dd>
                      </div>
                    ) : null}
                    {BigInt(cart.couponDiscountCents) > 0n ? (
                      <div className="flex min-w-0 flex-wrap justify-between gap-2 text-success">
                        <dt>Cupón</dt>
                        <dd className="font-mono tabular-nums">
                          −{formatCopCents(cart.couponDiscountCents)}
                        </dd>
                      </div>
                    ) : null}
                    <div className="flex min-w-0 flex-wrap justify-between gap-2 border-t border-border pt-3 text-lg font-bold text-foreground">
                      <dt>Total</dt>
                      <dd className="font-mono tabular-nums">{formatCopCents(cart.totalCents)}</dd>
                    </div>
                  </dl>
                  {manageable ? (
                    <AssistedCouponForm cartId={id} code={cart.coupon?.code ?? null} />
                  ) : cart.coupon ? (
                    <p className="text-sm text-foreground">
                      Cupón: <span className="font-mono">{cart.coupon.code}</span>
                    </p>
                  ) : null}
                  <p className="text-xs text-muted-foreground">
                    Vigencia: {dateFormatter.format(effectiveExpiresAt)} · Última validación:{" "}
                    {dateFormatter.format(new Date(cart.revalidatedAt))}
                  </p>
                </AdminCard>

                <div className="space-y-4">
                  {manageable ? (
                    <>
                      <AssistedIssueLinkForm
                        cartId={id}
                        hasLink={record.assistedTokenHash !== null}
                      />
                      {!cart.canContinue ? (
                        <p
                          role="alert"
                          className="rounded-xl border border-warning bg-card p-4 text-sm text-foreground shadow-2xs"
                        >
                          Resuelve las alertas de inventario, productos o paquetes antes de emitir.
                          El servicio volverá a validarlas de forma transaccional.
                        </p>
                      ) : null}
                      <AssistedCancelForm cartId={id} />
                    </>
                  ) : (
                    <AdminCard title="Gestión bloqueada">
                      <p className="text-sm text-muted-foreground">
                        {!canWrite
                          ? "Tu rol tiene acceso de solo lectura."
                          : record.assistedClaimedAt
                            ? "El cliente ya aceptó esta venta; el enlace quedó invalidado."
                            : "La venta no está activa o ya expiró."}
                      </p>
                    </AdminCard>
                  )}
                </div>
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}
