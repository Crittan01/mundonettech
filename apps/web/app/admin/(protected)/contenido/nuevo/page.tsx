import { CmsPageForm } from "@/components/admin/cms-forms";
import { CmsStepUp } from "@/components/admin/cms-step-up";
import { AdminCard, AdminPageHeader } from "@/components/admin/ui";
import { requireAdminPage } from "@/lib/security/admin-auth";
import { getCanonicalStorefrontTokens } from "@/lib/storefront-tokens";

export const metadata = { title: "Crear página editorial" };

export default async function NewCmsPage() {
  const [session, tokens] = await Promise.all([
    requireAdminPage("content:write"),
    getCanonicalStorefrontTokens(),
  ]);
  return (
    <div className="min-w-0 space-y-8">
      <AdminPageHeader
        backHref="/admin/contenido"
        backLabel="Volver al contenido"
        eyebrow="CMS editorial"
        title="Crear página"
        description="Define metadatos y el primer bloque. Todo contenido inicia como borrador versionado."
      />
      <CmsStepUp session={session} />
      <AdminCard headingId="cms-new-page" title="Metadatos y bloque inicial">
        <CmsPageForm tokens={tokens} />
      </AdminCard>
    </div>
  );
}
