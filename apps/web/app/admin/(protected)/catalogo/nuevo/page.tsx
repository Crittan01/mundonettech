import { CatalogService } from "@mundonettech/db";

import { CatalogProductForm } from "@/components/admin/catalog-forms";
import { CmsStepUp } from "@/components/admin/cms-step-up";
import { AdminCard, AdminPageHeader, AdminStatusBadge } from "@/components/admin/ui";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Crear producto" };

export default async function NewCatalogProductPage() {
  const session = await requireAdminPage("catalog:write");
  const references = await new CatalogService(getDatabase()).getReferences();
  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Catálogo"
        title="Crear producto"
        backHref="/admin/catalogo"
        backLabel="Volver al catálogo"
        badge={<AdminStatusBadge label="MFA requerido" tone="primary" dot />}
        description="Registra el producto y su primera variante. Los cambios exigen MFA reciente y quedan en auditoría."
      />
      <CmsStepUp session={session} />
      <AdminCard
        title="Ficha base y variante inicial"
        description="Completa la taxonomía, configuración fiscal, datos SEO y el primer SKU operativo."
      >
        <CatalogProductForm references={references} />
      </AdminCard>
    </div>
  );
}
