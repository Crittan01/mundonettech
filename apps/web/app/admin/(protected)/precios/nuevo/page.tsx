import { hasAdminPermission } from "@mundonettech/core";
import { notFound } from "next/navigation";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import { BundleForm, CouponForm, WholesaleTierForm } from "@/components/admin/pricing-forms";
import { AdminCard, AdminLinkTabs, AdminPageHeader, AdminStatusBadge } from "@/components/admin/ui";
import { single } from "@/lib/admin-search-params";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Crear registro comercial" };

const types = ["mayoristas", "cupones", "bundles"] as const;
type PricingCreateType = (typeof types)[number];
const typeLabels: Record<PricingCreateType, string> = {
  mayoristas: "Escala mayorista",
  cupones: "Cupón",
  bundles: "Paquete",
};

export default async function NewPricingPage({ searchParams }: PageProps<"/admin/precios/nuevo">) {
  const session = await requireAdminPage("pricing:write");
  if (!hasAdminPermission(session.profile.role, "pricing:write")) notFound();
  const query = await searchParams;
  const rawType = single(query.tipo)?.trim();
  const type: PricingCreateType = !rawType
    ? "mayoristas"
    : (types as readonly string[]).includes(rawType)
      ? (rawType as PricingCreateType)
      : rawType === "paquetes"
        ? "bundles"
        : "mayoristas";
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <AdminPageHeader
        eyebrow="Precios y promociones"
        title={`Crear ${typeLabels[type].toLowerCase()}`}
        backHref={`/admin/precios?vista=${type}`}
        backLabel="Volver a precios"
        badge={<AdminStatusBadge label="MFA requerido" tone="primary" dot />}
        description="La operación exige MFA reciente y registra el actor, antes/después y contexto de solicitud."
      />
      <AdminLinkTabs
        ariaLabel="Tipo de registro comercial"
        items={types.map((item) => ({
          href: `/admin/precios/nuevo?tipo=${item}`,
          label: typeLabels[item],
          active: type === item,
        }))}
      />
      <CmsStepUp session={session} />
      <AdminCard title={typeLabels[type]}>
        {type === "mayoristas" ? (
          <WholesaleTierForm
            defaults={{
              scope: "VARIANT",
              target: "",
              minimumQuantity: "10",
              unitPriceCents: "",
              active: true,
            }}
          />
        ) : null}
        {type === "cupones" ? (
          <CouponForm
            defaults={{
              code: "",
              name: "",
              discountType: "PERCENTAGE",
              status: "DRAFT",
              percentageBps: "1000",
              amountCents: "",
              maximumDiscountCents: "",
              minimumSubtotalCents: "0",
              startsAt: "",
              endsAt: "",
              maximumUsages: "",
              perCustomerUsages: "",
              productSlugs: "",
              categorySlugs: "",
            }}
          />
        ) : null}
        {type === "bundles" ? (
          <BundleForm
            defaults={{
              slug: "",
              name: "",
              description: "",
              status: "DRAFT",
              priceCents: "",
              discountCents: "0",
              items: "",
            }}
          />
        ) : null}
      </AdminCard>
    </div>
  );
}
