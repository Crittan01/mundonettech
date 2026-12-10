import { hasAdminPermission } from "@mundonettech/core";
import { CatalogService } from "@mundonettech/db";
import { ArrowRight, FolderTree, Layers, Package, Tag } from "lucide-react";
import Link from "next/link";

import { TaxonomyWorkspace } from "@/components/admin/catalog/taxonomy-workspace";
import { CmsStepUp } from "@/components/admin/cms-step-up";
import { AdminKpiCard, AdminNoticeBanner, AdminPageHeader } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Categorías y marcas" };

const numberFormatter = new Intl.NumberFormat("es-CO");

export default async function AdminCategoriesAndBrandsPage({
  searchParams,
}: PageProps<"/admin/categorias">) {
  const [session, query] = await Promise.all([requireAdminPage("catalog:read"), searchParams]);
  const defaultTabId = query.tab === "marcas" ? "marcas" : "categorias";
  const canWrite = hasAdminPermission(session.profile.role, "catalog:write");
  const { categories, brands } = await new CatalogService(getDatabase()).adminListTaxonomy();

  const subcategoriesCount = categories.filter((category) => category.depth > 0).length;
  const totalClassifiedProducts = categories.reduce(
    (sum, category) => sum + category.productCount,
    0,
  );
  const parentOptions = categories.map((category) => ({
    id: category.id,
    name: category.name,
    depth: category.depth,
    materializedPath: category.materializedPath,
  }));

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Catálogo"
        title="Categorías y marcas"
        description="Organiza el árbol de categorías y las marcas que estructuran el catálogo, los filtros de tienda y el SEO."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/admin/catalogo" prefetch={false}>
              <span>Ver productos</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </Button>
        }
      />

      {canWrite ? (
        <CmsStepUp session={session} />
      ) : (
        <AdminNoticeBanner tone="neutral">
          Vista de solo lectura para tu rol actual. Necesitas permiso de edición de catálogo para
          crear, editar o archivar categorías y marcas.
        </AdminNoticeBanner>
      )}

      <section
        aria-label="Resumen de taxonomía"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <AdminKpiCard
          variant="hero"
          label="Categorías activas"
          value={numberFormatter.format(categories.length)}
          hint="Árbol publicado para filtros y SEO"
          icon={<FolderTree className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Subcategorías"
          value={numberFormatter.format(subcategoriesCount)}
          tone="info"
          icon={<Layers className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Marcas activas"
          value={numberFormatter.format(brands.length)}
          tone="success"
          icon={<Tag className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Productos clasificados"
          value={numberFormatter.format(totalClassifiedProducts)}
          tone="neutral"
          icon={<Package className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
      </section>

      <TaxonomyWorkspace
        categories={categories}
        brands={brands}
        parentOptions={parentOptions}
        defaultTabId={defaultTabId}
        canWrite={canWrite}
      />
    </div>
  );
}
