import { hasAdminPermission } from "@mundonettech/core";
import { CatalogService } from "@mundonettech/db";
import { ArrowRight, FolderTree, Layers, Package, Tag } from "lucide-react";
import Link from "next/link";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import {
  ArchiveBrandForm,
  ArchiveCategoryForm,
  CreateBrandForm,
  CreateCategoryForm,
  EditBrandForm,
  EditCategoryForm,
} from "@/components/admin/taxonomy-forms";
import {
  AdminCard,
  AdminEmptyState,
  AdminKpiCard,
  AdminPageHeader,
  AdminStatusBadge,
  AdminTabs,
} from "@/components/admin/ui";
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
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Catálogo"
        title="Categorías y marcas"
        description="Organiza el árbol de categorías y las marcas que estructuran el catálogo, los filtros de tienda y el SEO."
        actions={
          <Link
            href="/admin/catalogo"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-foreground shadow-xs transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground"
          >
            <span>Ver productos</span>
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        }
      />

      {canWrite ? (
        <CmsStepUp session={session} />
      ) : (
        <AdminCard padding="compact">
          <p className="text-sm text-muted-foreground">
            Vista de solo lectura para tu rol actual. Necesitas permiso de edición de catálogo para
            crear, editar o archivar categorías y marcas.
          </p>
        </AdminCard>
      )}

      <section
        aria-label="Resumen de taxonomía"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <AdminKpiCard
          label="Categorías activas"
          value={numberFormatter.format(categories.length)}
          tone="primary"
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

      <AdminTabs
        ariaLabel="Secciones de taxonomía del catálogo"
        defaultTabId={defaultTabId}
        tabs={[
          {
            id: "categorias",
            label: "Categorías",
            badge: numberFormatter.format(categories.length),
            content: (
              <div className="space-y-6">
                {canWrite ? (
                  <AdminCard
                    headingId="create-category-title"
                    title="Nueva categoría"
                    description="Crea una categoría principal o una subcategoría dentro del árbol existente."
                  >
                    <CreateCategoryForm parentOptions={parentOptions} />
                  </AdminCard>
                ) : null}

                <AdminCard
                  headingId="categories-list-title"
                  title={`Árbol de categorías (${numberFormatter.format(categories.length)})`}
                  description="Las categorías con productos o subcategorías activas están protegidas contra archivo accidental."
                >
                  {categories.length === 0 ? (
                    <AdminEmptyState
                      title="No hay categorías registradas"
                      description="Crea la primera categoría para organizar tus productos en la tienda."
                    />
                  ) : (
                    <ul className="space-y-4">
                      {categories.map((category) => (
                        <li
                          key={category.id}
                          className="space-y-4 rounded-xl border border-border/80 bg-secondary/35 p-4"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="text-sm font-semibold text-foreground">
                                  {"— ".repeat(category.depth)}
                                  {category.name}
                                </h3>
                                <span className="font-mono text-xs text-muted-foreground">
                                  /categoria/{category.slug}
                                </span>
                                <AdminStatusBadge
                                  tone={category.depth === 0 ? "primary" : "info"}
                                  label={
                                    category.depth === 0
                                      ? "Raíz"
                                      : `Nivel ${category.depth} · ${category.parentName ?? "Subcategoría"}`
                                  }
                                />
                              </div>
                              <p className="text-xs text-muted-foreground">
                                Orden {numberFormatter.format(category.position)} ·{" "}
                                {numberFormatter.format(category.productCount)}{" "}
                                {category.productCount === 1 ? "producto" : "productos"} ·{" "}
                                {numberFormatter.format(category.childCount)}{" "}
                                {category.childCount === 1 ? "subcategoría" : "subcategorías"}
                              </p>
                            </div>
                            {canWrite ? <ArchiveCategoryForm category={category} /> : null}
                          </div>
                          {canWrite ? (
                            <EditCategoryForm category={category} parentOptions={parentOptions} />
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </AdminCard>
              </div>
            ),
          },
          {
            id: "marcas",
            label: "Marcas",
            badge: numberFormatter.format(brands.length),
            content: (
              <div className="space-y-6">
                {canWrite ? (
                  <AdminCard
                    headingId="create-brand-title"
                    title="Nueva marca"
                    description="Registra marcas tecnológicas para productos y tablas de compatibilidad."
                  >
                    <CreateBrandForm />
                  </AdminCard>
                ) : null}

                <AdminCard
                  headingId="brands-list-title"
                  title={`Marcas registradas (${numberFormatter.format(brands.length)})`}
                  description="Las marcas vinculadas a productos o dispositivos de compatibilidad activos no se pueden archivar."
                >
                  {brands.length === 0 ? (
                    <AdminEmptyState
                      title="No hay marcas registradas"
                      description="Agrega la primera marca para clasificar tus productos."
                    />
                  ) : (
                    <ul className="space-y-4">
                      {brands.map((brand) => (
                        <li
                          key={brand.id}
                          className="space-y-4 rounded-xl border border-border/80 bg-secondary/35 p-4"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="text-sm font-semibold text-foreground">
                                  {brand.name}
                                </h3>
                                <span className="font-mono text-xs text-muted-foreground">
                                  /marca/{brand.slug}
                                </span>
                              </div>
                              <p className="text-xs text-muted-foreground">
                                {numberFormatter.format(brand.productCount)}{" "}
                                {brand.productCount === 1 ? "producto" : "productos"} ·{" "}
                                {numberFormatter.format(brand.deviceCount)}{" "}
                                {brand.deviceCount === 1 ? "dispositivo" : "dispositivos"}
                              </p>
                            </div>
                            {canWrite ? <ArchiveBrandForm brand={brand} /> : null}
                          </div>
                          {canWrite ? <EditBrandForm brand={brand} /> : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </AdminCard>
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}
