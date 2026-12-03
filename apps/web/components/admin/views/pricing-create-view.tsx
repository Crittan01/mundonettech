import { hasAdminPermission } from "@mundonettech/core";
import { notFound } from "next/navigation";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import { BundleForm, CouponForm, WholesaleTierForm } from "@/components/admin/pricing-forms";
import { AdminCard, AdminPageHeader, AdminStatusBadge } from "@/components/admin/ui";
import type { PricingResource } from "@/components/admin/views/pricing-list-view";
import { requireAdminPage } from "@/lib/security/admin-auth";

const createMeta: Record<
  PricingResource,
  { readonly title: string; readonly cardTitle: string; readonly backLabel: string }
> = {
  cupones: {
    title: "Crear cupón",
    cardTitle: "Cupón promocional",
    backLabel: "Volver a cupones",
  },
  mayorista: {
    title: "Crear escala mayorista",
    cardTitle: "Escala mayorista",
    backLabel: "Volver a escalas mayoristas",
  },
  paquetes: {
    title: "Crear paquete",
    cardTitle: "Paquete promocional",
    backLabel: "Volver a paquetes y bundles",
  },
};

export async function PricingCreateView({ resource }: { readonly resource: PricingResource }) {
  const session = await requireAdminPage("pricing:write");
  if (!hasAdminPermission(session.profile.role, "pricing:write")) notFound();
  const meta = createMeta[resource];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <AdminPageHeader
        eyebrow="Promociones"
        title={meta.title}
        backHref={`/admin/${resource}`}
        backLabel={meta.backLabel}
        badge={<AdminStatusBadge label="MFA requerido" tone="primary" dot />}
        description="La operación exige MFA reciente y registra el actor, antes/después y contexto de solicitud."
      />
      <CmsStepUp session={session} />
      <AdminCard title={meta.cardTitle}>
        {resource === "mayorista" ? (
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
        {resource === "cupones" ? (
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
        {resource === "paquetes" ? (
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
