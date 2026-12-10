"use client";

import { Pencil, Plus } from "lucide-react";
import { useMemo, useState } from "react";

import {
  ArchiveBrandForm,
  ArchiveCategoryForm,
  CreateBrandForm,
  CreateCategoryForm,
  EditBrandForm,
  EditCategoryForm,
  type CategoryOption,
  type EditableBrand,
  type EditableCategory,
} from "@/components/admin/taxonomy-forms";
import {
  AdminCard,
  AdminDataTable,
  AdminEmptyState,
  AdminSlideOver,
  AdminStatusBadge,
  AdminTabs,
  type AdminDataTableColumn,
  type AdminDataTableRow,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";

export interface TaxonomyCategoryItem extends EditableCategory {
  readonly depth: number;
  readonly parentName: string | null;
}

export interface TaxonomyBrandItem extends EditableBrand {
  readonly deviceCount: number;
}

const numberFormatter = new Intl.NumberFormat("es-CO");

const categoryColumns: readonly AdminDataTableColumn[] = [
  { key: "name", header: "Categoría y ruta", sortable: true, hideOnMobile: true },
  { key: "level", header: "Jerarquía", sortable: true },
  { key: "position", header: "Orden", align: "right", sortable: true, mono: true },
  { key: "usage", header: "Productos y subcategorías", align: "right", sortable: true },
  { key: "actions", header: "Acciones", align: "right", hideOnMobile: true },
];

const brandColumns: readonly AdminDataTableColumn[] = [
  { key: "name", header: "Marca y ruta", sortable: true, hideOnMobile: true },
  { key: "products", header: "Productos", align: "right", sortable: true, mono: true },
  { key: "devices", header: "Dispositivos", align: "right", sortable: true, mono: true },
  { key: "actions", header: "Acciones", align: "right", hideOnMobile: true },
];

export function TaxonomyWorkspace({
  categories,
  brands,
  parentOptions,
  defaultTabId,
  canWrite,
}: {
  readonly categories: readonly TaxonomyCategoryItem[];
  readonly brands: readonly TaxonomyBrandItem[];
  readonly parentOptions: readonly CategoryOption[];
  readonly defaultTabId: "categorias" | "marcas";
  readonly canWrite: boolean;
}) {
  const [createCategoryOpen, setCreateCategoryOpen] = useState(false);
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [createBrandOpen, setCreateBrandOpen] = useState(false);
  const [editingBrandId, setEditingBrandId] = useState<string | null>(null);

  const editingCategory = useMemo(
    () =>
      editingCategoryId ? (categories.find((item) => item.id === editingCategoryId) ?? null) : null,
    [categories, editingCategoryId],
  );
  const editingBrand = useMemo(
    () => (editingBrandId ? (brands.find((item) => item.id === editingBrandId) ?? null) : null),
    [brands, editingBrandId],
  );

  const categoryRows: readonly AdminDataTableRow[] = useMemo(
    () =>
      categories.map((category) => {
        const levelBadge = (
          <AdminStatusBadge
            tone={category.depth === 0 ? "primary" : "info"}
            label={
              category.depth === 0
                ? "Raíz"
                : `Nivel ${category.depth} · ${category.parentName ?? "Subcategoría"}`
            }
          />
        );
        return {
          id: category.id,
          testId: `taxonomy-category-row-${category.slug}`,
          cells: {
            name: (
              <div className="min-w-0">
                <p className="font-semibold text-foreground">
                  {"— ".repeat(category.depth)}
                  {category.name}
                </p>
                <p className="font-mono text-xs text-muted-foreground">
                  /categoria/{category.slug}
                </p>
              </div>
            ),
            level: levelBadge,
            position: numberFormatter.format(category.position),
            usage: (
              <span className="text-xs text-muted-foreground tabular-nums">
                {numberFormatter.format(category.productCount)}{" "}
                {category.productCount === 1 ? "prod." : "prods."} ·{" "}
                {numberFormatter.format(category.childCount)}{" "}
                {category.childCount === 1 ? "subcat." : "subcats."}
              </span>
            ),
            actions: canWrite ? (
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid={`taxonomy-category-edit-${category.slug}`}
                  onClick={() => setEditingCategoryId(category.id)}
                >
                  <Pencil className="size-3.5" aria-hidden="true" />
                  <span>Editar</span>
                </Button>
                <ArchiveCategoryForm category={category} />
              </div>
            ) : (
              <span className="text-xs text-muted-foreground">Solo lectura</span>
            ),
          },
          sortValues: {
            name: category.name,
            level: category.depth,
            position: category.position,
            usage: category.productCount,
          },
          mobileTitle: `${"— ".repeat(category.depth)}${category.name}`,
          mobileSubtitle: `/categoria/${category.slug}`,
          mobileBadge: levelBadge,
          mobileFooter: canWrite ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setEditingCategoryId(category.id)}
              >
                <Pencil className="size-3.5" aria-hidden="true" />
                <span>Editar</span>
              </Button>
              <ArchiveCategoryForm category={category} />
            </div>
          ) : undefined,
        };
      }),
    [canWrite, categories],
  );

  const brandRows: readonly AdminDataTableRow[] = useMemo(
    () =>
      brands.map((brand) => ({
        id: brand.id,
        testId: `taxonomy-brand-row-${brand.slug}`,
        cells: {
          name: (
            <div className="min-w-0">
              <p className="font-semibold text-foreground">{brand.name}</p>
              <p className="font-mono text-xs text-muted-foreground">/marca/{brand.slug}</p>
            </div>
          ),
          products: numberFormatter.format(brand.productCount),
          devices: numberFormatter.format(brand.deviceCount),
          actions: canWrite ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid={`taxonomy-brand-edit-${brand.slug}`}
                onClick={() => setEditingBrandId(brand.id)}
              >
                <Pencil className="size-3.5" aria-hidden="true" />
                <span>Editar</span>
              </Button>
              <ArchiveBrandForm brand={brand} />
            </div>
          ) : (
            <span className="text-xs text-muted-foreground">Solo lectura</span>
          ),
        },
        sortValues: {
          name: brand.name,
          products: brand.productCount,
          devices: brand.deviceCount,
        },
        mobileTitle: brand.name,
        mobileSubtitle: `/marca/${brand.slug}`,
        mobileFooter: canWrite ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setEditingBrandId(brand.id)}
            >
              <Pencil className="size-3.5" aria-hidden="true" />
              <span>Editar</span>
            </Button>
            <ArchiveBrandForm brand={brand} />
          </div>
        ) : undefined,
      })),
    [brands, canWrite],
  );

  return (
    <>
      <AdminTabs
        ariaLabel="Secciones de taxonomía del catálogo"
        defaultTabId={defaultTabId}
        tabs={[
          {
            id: "categorias",
            label: "Categorías",
            badge: numberFormatter.format(categories.length),
            content: (
              <AdminCard
                headingId="categories-list-title"
                title={`Árbol de categorías (${numberFormatter.format(categories.length)})`}
                description="Las categorías con productos o subcategorías activas están protegidas contra archivo accidental."
                actions={
                  canWrite ? (
                    <Button
                      type="button"
                      size="sm"
                      data-testid="taxonomy-new-category-open"
                      onClick={() => setCreateCategoryOpen(true)}
                    >
                      <Plus className="size-4" aria-hidden="true" />
                      <span>Nueva categoría</span>
                    </Button>
                  ) : undefined
                }
              >
                {categories.length === 0 ? (
                  <AdminEmptyState
                    title="No hay categorías registradas"
                    description="Crea la primera categoría para organizar tus productos en la tienda."
                  />
                ) : (
                  <AdminDataTable
                    caption="Árbol de categorías del catálogo con orden, jerarquía y uso"
                    ariaLabel="Tabla de categorías"
                    columns={categoryColumns}
                    rows={categoryRows}
                    minWidthClass="min-w-[820px]"
                  />
                )}
              </AdminCard>
            ),
          },
          {
            id: "marcas",
            label: "Marcas",
            badge: numberFormatter.format(brands.length),
            content: (
              <AdminCard
                headingId="brands-list-title"
                title={`Marcas registradas (${numberFormatter.format(brands.length)})`}
                description="Las marcas vinculadas a productos o dispositivos de compatibilidad activos no se pueden archivar."
                actions={
                  canWrite ? (
                    <Button
                      type="button"
                      size="sm"
                      data-testid="taxonomy-new-brand-open"
                      onClick={() => setCreateBrandOpen(true)}
                    >
                      <Plus className="size-4" aria-hidden="true" />
                      <span>Nueva marca</span>
                    </Button>
                  ) : undefined
                }
              >
                {brands.length === 0 ? (
                  <AdminEmptyState
                    title="No hay marcas registradas"
                    description="Agrega la primera marca para clasificar tus productos."
                  />
                ) : (
                  <AdminDataTable
                    caption="Marcas registradas con productos y dispositivos vinculados"
                    ariaLabel="Tabla de marcas"
                    columns={brandColumns}
                    rows={brandRows}
                    minWidthClass="min-w-[740px]"
                  />
                )}
              </AdminCard>
            ),
          },
        ]}
      />

      <AdminSlideOver
        open={createCategoryOpen}
        onClose={() => setCreateCategoryOpen(false)}
        width="md"
        eyebrow="Taxonomía del catálogo"
        title="Nueva categoría"
        subtitle="Crea una categoría principal o una subcategoría dentro del árbol existente."
        testId="taxonomy-create-category-drawer"
        closeLabel="Cerrar creación de categoría"
      >
        <CreateCategoryForm parentOptions={parentOptions} />
      </AdminSlideOver>

      <AdminSlideOver
        open={editingCategory !== null}
        onClose={() => setEditingCategoryId(null)}
        width="md"
        eyebrow="Editar categoría"
        title={editingCategory ? editingCategory.name : ""}
        subtitle={editingCategory ? `/categoria/${editingCategory.slug}` : undefined}
        testId="taxonomy-edit-category-drawer"
        closeLabel="Cerrar edición de categoría"
      >
        {editingCategory ? (
          <EditCategoryForm
            key={editingCategory.id}
            category={editingCategory}
            parentOptions={parentOptions}
          />
        ) : null}
      </AdminSlideOver>

      <AdminSlideOver
        open={createBrandOpen}
        onClose={() => setCreateBrandOpen(false)}
        width="md"
        eyebrow="Taxonomía del catálogo"
        title="Nueva marca"
        subtitle="Registra marcas tecnológicas para productos y tablas de compatibilidad."
        testId="taxonomy-create-brand-drawer"
        closeLabel="Cerrar creación de marca"
      >
        <CreateBrandForm />
      </AdminSlideOver>

      <AdminSlideOver
        open={editingBrand !== null}
        onClose={() => setEditingBrandId(null)}
        width="md"
        eyebrow="Editar marca"
        title={editingBrand ? editingBrand.name : ""}
        subtitle={editingBrand ? `/marca/${editingBrand.slug}` : undefined}
        testId="taxonomy-edit-brand-drawer"
        closeLabel="Cerrar edición de marca"
      >
        {editingBrand ? <EditBrandForm key={editingBrand.id} brand={editingBrand} /> : null}
      </AdminSlideOver>
    </>
  );
}
