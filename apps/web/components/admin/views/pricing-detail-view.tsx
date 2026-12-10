import { formatCopCents, hasAdminPermission } from "@mundonettech/core";
import { PricingService } from "@mundonettech/db";
import { notFound } from "next/navigation";
import { z } from "zod";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import {
  ArchivePricingForm,
  BundleForm,
  CouponForm,
  WholesaleTierForm,
} from "@/components/admin/pricing-forms";
import { AdminCard, AdminPageHeader, AdminStatusBadge } from "@/components/admin/ui";
import type { PricingResource } from "@/components/admin/views/pricing-list-view";
import { formatPercentageBps } from "@/components/forms/numeric-utils";
import { productStatusLabels, wholesaleScopeLabels } from "@/lib/admin-presenters";
import { bogotaInputValue, formatBogotaDate } from "@/lib/admin-pricing-presenters";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

const archiveKindMap = {
  mayorista: "mayoristas",
  cupones: "cupones",
  paquetes: "bundles",
} as const;

const backLabels: Record<PricingResource, string> = {
  cupones: "Volver a cupones",
  mayorista: "Volver a escalas mayoristas",
  paquetes: "Volver a paquetes y bundles",
};

const eyebrows: Record<PricingResource, string> = {
  cupones: "Cupón",
  mayorista: "Escala mayorista",
  paquetes: "Paquete",
};

export async function PricingDetailView({
  resource,
  id,
  searchParams,
}: {
  readonly resource: PricingResource;
  readonly id: string;
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [session, query] = await Promise.all([requireAdminPage("pricing:read"), searchParams]);
  if (!z.string().uuid().safeParse(id).success) notFound();

  const service = new PricingService(getDatabase());
  const [wholesale, coupon, bundle] = await Promise.all([
    resource === "mayorista" ? service.getWholesaleTier(id) : null,
    resource === "cupones" ? service.getCoupon(id) : null,
    resource === "paquetes" ? service.getBundle(id) : null,
  ]);
  const record = wholesale ?? coupon ?? bundle;
  if (!record) notFound();

  const canWrite = hasAdminPermission(session.profile.role, "pricing:write");
  const title = wholesale
    ? (wholesale.variant?.sku ??
      wholesale.product?.name ??
      wholesale.category?.name ??
      "Escala global")
    : coupon
      ? coupon.code
      : bundle!.name;
  const statusKey = wholesale
    ? wholesale.active
      ? "ACTIVE"
      : "INACTIVE"
    : (coupon ?? bundle)!.status;
  const statusLabel = wholesale
    ? wholesale.active
      ? "Activa"
      : "Inactiva"
    : ((productStatusLabels as Record<string, string | undefined>)[(coupon ?? bundle)!.status] ??
      (coupon ?? bundle)!.status);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <AdminPageHeader
        eyebrow={eyebrows[resource]}
        title={<span className="break-all">{title}</span>}
        backHref={`/admin/${resource}`}
        backLabel={backLabels[resource]}
        badge={<AdminStatusBadge status={statusKey} label={statusLabel} dot />}
        meta={
          <>
            ID <span className="font-mono">{id}</span> · Actualizado{" "}
            {formatBogotaDate(record.updatedAt)}
          </>
        }
      />
      {query.creado === "1" ? (
        <p
          role="status"
          className="rounded-xl border border-success/40 bg-card p-4 text-sm font-medium text-foreground shadow-2xs"
        >
          Registro creado con persistencia y auditoría completas.
        </p>
      ) : null}
      {!canWrite ? (
        <AdminCard
          title="Vista de solo lectura"
          description="Tu rol permite consultar esta configuración, pero no modificarla ni archivarla."
        >
          <dl className="space-y-2 text-sm">
            <div>
              <dt className="inline font-medium text-foreground">Estado: </dt>
              <dd className="inline text-muted-foreground">{statusLabel}</dd>
            </div>
            <div>
              <dt className="inline font-medium text-foreground">
                Actualizado (hora de Colombia):{" "}
              </dt>
              <dd className="inline text-muted-foreground">{formatBogotaDate(record.updatedAt)}</dd>
            </div>
            {wholesale ? (
              <>
                <div>
                  <dt className="inline font-medium text-foreground">Alcance: </dt>
                  <dd className="inline text-muted-foreground">
                    {(wholesaleScopeLabels as Record<string, string | undefined>)[
                      wholesale.scope
                    ] ?? wholesale.scope}
                  </dd>
                </div>
                <div>
                  <dt className="inline font-medium text-foreground">Cantidad mínima: </dt>
                  <dd className="inline text-muted-foreground">{wholesale.minimumQuantity}</dd>
                </div>
                <div>
                  <dt className="inline font-medium text-foreground">Precio unitario: </dt>
                  <dd className="inline text-muted-foreground">
                    {formatCopCents(wholesale.unitPriceCents)}
                  </dd>
                </div>
              </>
            ) : null}
            {coupon ? (
              <>
                <div>
                  <dt className="inline font-medium text-foreground">Beneficio: </dt>
                  <dd className="inline text-muted-foreground">
                    {coupon.discountType === "PERCENTAGE" && coupon.percentageBps !== null
                      ? formatPercentageBps(BigInt(coupon.percentageBps))
                      : coupon.amountCents !== null
                        ? formatCopCents(coupon.amountCents)
                        : "Sin definir"}
                    {coupon.maximumDiscountCents !== null
                      ? ` · tope ${formatCopCents(coupon.maximumDiscountCents)}`
                      : ""}
                  </dd>
                </div>
                <div>
                  <dt className="inline font-medium text-foreground">Subtotal mínimo: </dt>
                  <dd className="inline text-muted-foreground">
                    {formatCopCents(coupon.minimumSubtotalCents)}
                  </dd>
                </div>
                <div>
                  <dt className="inline font-medium text-foreground">Vigencia: </dt>
                  <dd className="inline text-muted-foreground">
                    {coupon.startsAt ? formatBogotaDate(coupon.startsAt) : "Inmediata"} →{" "}
                    {coupon.endsAt ? formatBogotaDate(coupon.endsAt) : "Sin vencimiento"}
                  </dd>
                </div>
              </>
            ) : null}
            {bundle ? (
              <>
                <div>
                  <dt className="inline font-medium text-foreground">Precio base: </dt>
                  <dd className="inline text-muted-foreground">
                    {bundle.priceCents !== null
                      ? formatCopCents(bundle.priceCents)
                      : "Suma de componentes"}
                  </dd>
                </div>
                <div>
                  <dt className="inline font-medium text-foreground">Descuento: </dt>
                  <dd className="inline text-muted-foreground">
                    {formatCopCents(bundle.discountCents)}
                  </dd>
                </div>
                <div>
                  <dt className="inline font-medium text-foreground">Componentes: </dt>
                  <dd className="inline font-mono text-muted-foreground">
                    {bundle.items
                      .map((item) => `${item.variant.sku} × ${item.quantity}`)
                      .join(", ")}
                  </dd>
                </div>
              </>
            ) : null}
          </dl>
        </AdminCard>
      ) : null}
      {canWrite ? (
        <>
          <CmsStepUp session={session} />
          <AdminCard title="Configuración comercial">
            {wholesale ? (
              <WholesaleTierForm
                defaults={{
                  id,
                  scope: wholesale.scope,
                  target:
                    wholesale.variant?.sku ??
                    wholesale.product?.slug ??
                    wholesale.category?.slug ??
                    "",
                  minimumQuantity: String(wholesale.minimumQuantity),
                  unitPriceCents: wholesale.unitPriceCents.toString(),
                  active: wholesale.active,
                }}
              />
            ) : null}
            {coupon ? (
              <CouponForm
                defaults={{
                  id,
                  code: coupon.code,
                  name: coupon.name,
                  discountType: coupon.discountType,
                  status: coupon.status === "ACTIVE" ? "ACTIVE" : "DRAFT",
                  percentageBps: coupon.percentageBps?.toString() ?? "",
                  amountCents: coupon.amountCents?.toString() ?? "",
                  maximumDiscountCents: coupon.maximumDiscountCents?.toString() ?? "",
                  minimumSubtotalCents: coupon.minimumSubtotalCents.toString(),
                  startsAt: bogotaInputValue(coupon.startsAt),
                  endsAt: bogotaInputValue(coupon.endsAt),
                  maximumUsages: coupon.maximumUsages?.toString() ?? "",
                  perCustomerUsages: coupon.perCustomerUsages?.toString() ?? "",
                  productSlugs: coupon.products.map((entry) => entry.product.slug).join("\n"),
                  categorySlugs: coupon.categories.map((entry) => entry.category.slug).join("\n"),
                }}
              />
            ) : null}
            {bundle ? (
              <BundleForm
                defaults={{
                  id,
                  slug: bundle.slug,
                  name: bundle.name,
                  description: bundle.description ?? "",
                  status: bundle.status === "ACTIVE" ? "ACTIVE" : "DRAFT",
                  priceCents: bundle.priceCents?.toString() ?? "",
                  discountCents: bundle.discountCents.toString(),
                  items: bundle.items
                    .map((item) => `${item.variant.sku} | ${item.quantity}`)
                    .join("\n"),
                }}
              />
            ) : null}
          </AdminCard>
          <AdminCard
            title="Archivar registro"
            description="Retira este registro de futuras evaluaciones sin alterar pedidos ni auditoría histórica."
          >
            <ArchivePricingForm id={id} kind={archiveKindMap[resource]} />
          </AdminCard>
        </>
      ) : null}
    </div>
  );
}
