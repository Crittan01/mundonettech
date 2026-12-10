import { formatCopCents, hasAdminPermission } from "@mundonettech/core";
import { CatalogService } from "@mundonettech/db";
import { Image as ImageIcon, Layers, ListChecks, Package } from "lucide-react";
import { notFound } from "next/navigation";

import {
  CatalogAttributeForm,
  CatalogAttributeRemoveForm,
  CatalogCompatibilityForm,
  CatalogCompatibilityRemoveForm,
  CatalogProductForm,
  CatalogVariantForm,
} from "@/components/admin/catalog-forms";
import { CmsStepUp } from "@/components/admin/cms-step-up";
import { ProductMediaAdmin } from "@/components/admin/product-media-admin";
import {
  AdminCard,
  AdminDataTable,
  AdminEmptyState,
  AdminKpiCard,
  AdminNoticeBanner,
  AdminPageHeader,
  AdminStatusBadge,
  AdminTabs,
  CompactStockEditor,
  StorefrontVisibilityChip,
  resolveProductStorefrontVisibility,
  type AdminTabItem,
} from "@/components/admin/ui";
import { productStatusLabels, variantStatusLabels } from "@/lib/admin-presenters";
import { getDatabase } from "@/lib/db";
import { getPublicMediaOrigin } from "@/lib/env";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Editar producto" };

const numberFormatter = new Intl.NumberFormat("es-CO");

const fitLabels = {
  EXACT: "Compatibilidad directa",
  ADAPTER: "Requiere adaptador",
  NOT_COMPATIBLE: "No compatible",
} as const;

const taxGroupCodeLabels: Record<string, string> = {
  IVA_GENERAL: "IVA general 19 %",
  IVA_REDUCIDO: "IVA reducido 5 %",
  IVA_EXENTO: "Exento de IVA (0 %)",
  IVA_EXCLUIDO: "Excluido de IVA",
  COMPUTO_UVT: "Cómputo excluido hasta 50 UVT",
  MOVIL_UVT: "Móviles excluidos hasta 22 UVT",
};

function labelFor<T extends string>(map: Record<T, string>, value: string): string {
  return (map as Record<string, string | undefined>)[value] ?? value;
}

export default async function AdminCatalogProductPage({
  params,
  searchParams,
}: PageProps<"/admin/catalogo/[id]">) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const session = await requireAdminPage("catalog:read");
  const canWrite = hasAdminPermission(session.profile.role, "catalog:write");
  const service = new CatalogService(getDatabase());
  const product = await service.getAdminProduct(id, { includeCosts: canWrite });
  if (!product) notFound();
  const references = canWrite ? await service.getReferences() : null;
  const taxGroupLabel =
    references?.taxGroups.find((group) => group.id === product.taxGroupId)?.name ??
    taxGroupCodeLabels[product.taxGroup.code] ??
    product.taxGroup.code;
  const justCreated = query.created === "1";

  const activeVariantCount = product.variants.filter((v) => v.status === "ACTIVE").length;
  const totalAvailableStock = product.variants
    .filter((v) => v.status === "ACTIVE")
    .reduce((sum, variant) => {
      const variantAvailable = variant.stockLevels.reduce(
        (levelSum, level) =>
          levelSum + Math.max(0, level.onHand - level.committed - level.safetyStock),
        0,
      );
      return sum + variantAvailable;
    }, 0);
  const totalOnHandStock = product.variants.reduce(
    (sum, variant) =>
      sum + variant.stockLevels.reduce((levelSum, level) => levelSum + level.onHand, 0),
    0,
  );
  const totalCommittedStock = product.variants.reduce(
    (sum, variant) =>
      sum + variant.stockLevels.reduce((levelSum, level) => levelSum + level.committed, 0),
    0,
  );
  const activeMedia = product.media.filter((item) => item.deletedAt === null);
  const readyMediaCount = activeMedia.filter((item) => item.status === "READY").length;
  const visibilityState = resolveProductStorefrontVisibility({
    status: product.status,
    activeVariantCount,
    availableStock: totalAvailableStock,
  });

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Ficha de producto"
        title={product.name}
        backHref="/admin/catalogo"
        backLabel="Volver al catálogo"
        badge={
          <>
            <AdminStatusBadge
              status={product.status}
              label={labelFor(productStatusLabels, product.status)}
              dot
            />
            <StorefrontVisibilityChip
              state={visibilityState}
              publicHref={`/producto/${product.slug}`}
              publicLabel="Ver ficha pública"
            />
          </>
        }
        description={`${product.brand.name} · ${product.category.name} · ${taxGroupLabel}`}
        meta={
          <>
            Slug: <span className="font-mono break-all">{product.slug}</span>
          </>
        }
      />

      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <AdminKpiCard
          variant="hero"
          label="Variantes activas"
          value={`${activeVariantCount} / ${product.variants.length}`}
          hint={
            product.variants.find((v) => v.isDefault)?.sku
              ? `Principal: ${product.variants.find((v) => v.isDefault)?.sku}`
              : "Variantes registradas"
          }
          tone={activeVariantCount > 0 ? "success" : "warning"}
          icon={<Layers className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Stock disponible total"
          value={numberFormatter.format(totalAvailableStock)}
          hint={
            product.trackSerial
              ? "Control por serial/IMEI"
              : `${numberFormatter.format(totalOnHandStock)} físicos · ${numberFormatter.format(totalCommittedStock)} reservados`
          }
          tone={totalAvailableStock > 0 ? "success" : "warning"}
          icon={<Package className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Medios activos"
          value={numberFormatter.format(activeMedia.length)}
          hint={`${numberFormatter.format(readyMediaCount)} listos para tienda`}
          tone={readyMediaCount > 0 ? "primary" : "neutral"}
          icon={<ImageIcon className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Ficha y compatibilidad"
          value={numberFormatter.format(
            product.formattedAttributes.length + product.compatibility.length,
          )}
          hint={`${product.formattedAttributes.length} atributos · ${product.compatibility.length} equipos`}
          tone="info"
          icon={<ListChecks className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
      </div>

      {justCreated ? (
        <AdminNoticeBanner tone="success" role="status">
          Producto creado con su variante inicial y cambio registrado en auditoría. Ahora puedes
          completar variantes adicionales, ficha técnica y compatibilidad.
        </AdminNoticeBanner>
      ) : null}
      {query.mediaArchived === "1" ? (
        <AdminNoticeBanner tone="info" role="status">
          Medio archivado. Se retiró de la ficha pública sin borrar su objeto ni su historial.
        </AdminNoticeBanner>
      ) : null}

      {canWrite ? <CmsStepUp session={session} /> : null}

      <AdminTabs
        ariaLabel="Secciones del producto"
        defaultTabId={
          query.mediaArchived === "1"
            ? "medios"
            : typeof query.tab === "string" &&
                [
                  "general",
                  "variantes",
                  "medios",
                  "ficha-tecnica",
                  "compatibilidad",
                  "inventario",
                ].includes(query.tab)
              ? query.tab
              : "general"
        }
        tabs={
          [
            {
              id: "general",
              label: "General",
              content: (
                <AdminCard
                  id="general"
                  headingId="admin-general"
                  title={canWrite && references ? "Información general" : "Vista de solo lectura"}
                  description={
                    canWrite && references
                      ? "Taxonomía, estado comercial, garantía, serialización y metadatos SEO."
                      : "Tu rol permite consultar el catálogo, pero no modificarlo."
                  }
                >
                  {canWrite && references ? (
                    <CatalogProductForm
                      references={references}
                      product={{
                        id: product.id,
                        slug: product.slug,
                        name: product.name,
                        shortDescription: product.shortDescription ?? "",
                        description: product.description ?? "",
                        brandId: product.brandId,
                        categoryId: product.categoryId,
                        taxGroupId: product.taxGroupId,
                        status: product.status,
                        authenticity: product.authenticity,
                        retractPolicy: product.retractPolicy,
                        warrantyMonths: product.warrantyMonths,
                        trackSerial: product.trackSerial,
                        hasInventoryHistory: product.hasInventoryHistory,
                        seoTitle: product.seoTitle ?? "",
                        seoDescription: product.seoDescription ?? "",
                      }}
                    />
                  ) : (
                    <p className="text-sm break-words text-foreground">
                      Slug: <span className="font-mono break-all">{product.slug}</span> · Estado:{" "}
                      {labelFor(productStatusLabels, product.status)}
                    </p>
                  )}
                </AdminCard>
              ),
            },
            {
              id: "variantes",
              label: "Variantes",
              badge: product.variants.length,
              content: (
                <AdminCard
                  id="variantes"
                  headingId="admin-variants"
                  title="Variantes"
                  description="SKU, precios, identificadores GS1, configuración logística y ajuste rápido de inventario."
                >
                  <div className="space-y-6">
                    {product.variants.length === 0 ? (
                      <AdminEmptyState
                        title="Sin variantes registradas"
                        description="Crea la primera variante para definir precio, identificadores y dimensiones del producto."
                      />
                    ) : null}
                    {product.variants.map((variant) => {
                      const primaryLevel =
                        variant.stockLevels.find((level) => level.locationType === "LOCAL_MAIN") ??
                        variant.stockLevels.find((level) => level.locationType === "CLICK_COLLECT");
                      const locationId =
                        primaryLevel?.locationId ?? product.defaultStockLocation?.id ?? null;
                      const locationName =
                        primaryLevel?.locationName ?? product.defaultStockLocation?.name ?? null;

                      return (
                        <div key={variant.id} className="space-y-3">
                          <CompactStockEditor
                            productId={product.id}
                            variantId={variant.id}
                            sku={variant.sku}
                            trackSerial={product.trackSerial}
                            archived={product.status === "ARCHIVED"}
                            locationId={locationId}
                            locationName={locationName}
                            onHand={primaryLevel?.onHand ?? 0}
                            committed={primaryLevel?.committed ?? 0}
                            safetyStock={primaryLevel?.safetyStock ?? 0}
                            canWrite={canWrite}
                          />
                          {canWrite ? (
                            <CatalogVariantForm
                              productId={product.id}
                              variant={{
                                id: variant.id,
                                sku: variant.sku,
                                priceCents: variant.priceCents.toString(),
                                costCents: variant.costCents?.toString() ?? "",
                                compareAtPriceCents: variant.compareAtPriceCents?.toString() ?? "",
                                gtin: variant.gtin ?? "",
                                ean: variant.ean ?? "",
                                mpn: variant.mpn ?? "",
                                weightGrams: variant.weightGrams,
                                lengthMillimeters: variant.lengthMillimeters,
                                widthMillimeters: variant.widthMillimeters,
                                heightMillimeters: variant.heightMillimeters,
                                isDefault: variant.isDefault,
                                status: variant.status,
                              }}
                            />
                          ) : (
                            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-secondary/35 p-4 text-sm">
                              <div>
                                <span className="font-mono font-semibold text-foreground">
                                  {variant.sku}
                                </span>{" "}
                                · {formatCopCents(variant.priceCents.toString())}
                              </div>
                              <AdminStatusBadge
                                status={variant.status}
                                label={labelFor(variantStatusLabels, variant.status)}
                                dot
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {canWrite ? (
                      <details className="rounded-xl border border-border bg-secondary/30">
                        <summary className="cursor-pointer p-4 text-sm font-semibold text-foreground">
                          Añadir otra variante
                        </summary>
                        <div className="p-4 pt-0">
                          <CatalogVariantForm productId={product.id} />
                        </div>
                      </details>
                    ) : null}
                  </div>
                </AdminCard>
              ),
            },
            {
              id: "medios",
              label: "Medios",
              badge: activeMedia.length,
              content: (
                <AdminCard id="medios">
                  <ProductMediaAdmin
                    productId={product.id}
                    productName={product.name}
                    media={product.media}
                    variants={product.variants.map((variant) => ({
                      id: variant.id,
                      sku: variant.sku,
                    }))}
                    origin={getPublicMediaOrigin()}
                    canWrite={canWrite}
                  />
                </AdminCard>
              ),
            },
            {
              id: "ficha-tecnica",
              label: "Ficha técnica",
              badge: product.formattedAttributes.length,
              content: (
                <AdminCard
                  id="ficha-tecnica"
                  headingId="admin-attributes"
                  title="Ficha técnica"
                  description="Especificaciones tipadas para facetas de búsqueda, ficha pública y comparador."
                >
                  <div className="space-y-4">
                    {product.formattedAttributes.length > 0 ? (
                      <div className="space-y-3">
                        {product.formattedAttributes.map((attr) =>
                          canWrite && references ? (
                            <div key={attr.id} className="space-y-2">
                              <CatalogAttributeForm
                                productId={product.id}
                                attributes={references.attributes}
                                entry={{
                                  id: attr.id,
                                  attributeId: attr.attributeId,
                                  rawValue: attr.rawValue,
                                }}
                              />
                              <div className="flex justify-end">
                                <CatalogAttributeRemoveForm
                                  productId={product.id}
                                  attributeValueId={attr.id}
                                  label={attr.name}
                                />
                              </div>
                            </div>
                          ) : (
                            <article
                              key={attr.id}
                              className="rounded-xl border border-border bg-secondary/35 p-4 text-sm"
                            >
                              <span className="font-semibold text-foreground">
                                {attr.name}
                                {attr.unit ? ` (${attr.unit})` : ""}:
                              </span>{" "}
                              <span className="text-muted-foreground">{attr.displayValue}</span>
                            </article>
                          ),
                        )}
                      </div>
                    ) : (
                      <AdminEmptyState
                        title="Sin especificaciones técnicas"
                        description="Este producto aún no tiene especificaciones técnicas registradas."
                      />
                    )}
                    {canWrite && references ? (
                      <CatalogAttributeForm
                        productId={product.id}
                        attributes={references.attributes}
                      />
                    ) : null}
                  </div>
                </AdminCard>
              ),
            },
            {
              id: "compatibilidad",
              label: "Compatibilidad",
              badge: product.compatibility.length,
              content: (
                <AdminCard
                  id="compatibilidad"
                  headingId="admin-compatibility"
                  title="Compatibilidad de dispositivos"
                  description="Equipos compatibles verificados para orientar la compra y prevenir devoluciones."
                >
                  <div className="space-y-4">
                    {product.compatibility.length > 0 ? (
                      <ul className="space-y-3">
                        {product.compatibility.map((link) => {
                          const deviceLabel = `${link.device.brand.name} ${link.device.model}${
                            link.device.generation ? ` (${link.device.generation})` : ""
                          }`;
                          return (
                            <li
                              key={link.id}
                              className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-secondary/35 p-4 text-sm"
                            >
                              <div>
                                <p className="font-semibold text-foreground">{deviceLabel}</p>
                                <p className="text-muted-foreground">
                                  {fitLabels[link.fit]}
                                  {link.notes ? ` · ${link.notes}` : ""}
                                </p>
                              </div>
                              {canWrite ? (
                                <CatalogCompatibilityRemoveForm
                                  productId={product.id}
                                  compatibilityId={link.id}
                                  label={deviceLabel}
                                />
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      <AdminEmptyState
                        title="Sin compatibilidades registradas"
                        description="No se han asociado dispositivos de compatibilidad todavía."
                      />
                    )}
                    {canWrite && references ? (
                      <CatalogCompatibilityForm
                        productId={product.id}
                        devices={references.compatibilityDevices}
                      />
                    ) : null}
                  </div>
                </AdminCard>
              ),
            },
            {
              id: "inventario",
              label: "Resumen de variantes",
              badge: product.variants.length,
              content:
                product.variants.length > 0 ? (
                  <AdminDataTable
                    ariaLabel="Resumen de precios e inventario por variante"
                    caption="Variantes del producto con precio, estado y stock disponible"
                    columns={[
                      { key: "sku", header: "SKU", sortable: true, mono: true, hideOnMobile: true },
                      { key: "status", header: "Estado", sortable: true, hideOnMobile: true },
                      {
                        key: "price",
                        header: "Precio",
                        align: "right",
                        sortable: true,
                        mono: true,
                      },
                      {
                        key: "available",
                        header: "Disponible",
                        align: "right",
                        sortable: true,
                        mono: true,
                      },
                      {
                        key: "onHand",
                        header: "Físico",
                        align: "right",
                        sortable: true,
                        mono: true,
                      },
                    ]}
                    rows={product.variants.map((variant) => {
                      const available = variant.stockLevels.reduce(
                        (sum, level) =>
                          sum + Math.max(0, level.onHand - level.committed - level.safetyStock),
                        0,
                      );
                      const onHand = variant.stockLevels.reduce(
                        (sum, level) => sum + level.onHand,
                        0,
                      );
                      const statusLabel = labelFor(variantStatusLabels, variant.status);
                      return {
                        id: variant.id,
                        mobileTitle: <span className="font-mono">{variant.sku}</span>,
                        mobileSubtitle: variant.isDefault ? "Variante principal" : undefined,
                        mobileBadge: (
                          <AdminStatusBadge status={variant.status} label={statusLabel} dot />
                        ),
                        sortValues: {
                          sku: variant.sku,
                          status: statusLabel,
                          price: variant.priceCents,
                          available,
                          onHand,
                        },
                        cells: {
                          sku: (
                            <span className="inline-flex items-center gap-2">
                              <span>{variant.sku}</span>
                              {variant.isDefault ? (
                                <AdminStatusBadge label="Principal" tone="primary" />
                              ) : null}
                            </span>
                          ),
                          status: (
                            <AdminStatusBadge status={variant.status} label={statusLabel} dot />
                          ),
                          price: formatCopCents(variant.priceCents.toString()),
                          available: numberFormatter.format(available),
                          onHand: numberFormatter.format(onHand),
                        },
                      };
                    })}
                  />
                ) : (
                  <AdminEmptyState
                    title="Sin variantes para resumir"
                    description="La tabla de precios y existencias aparecerá cuando registres una variante."
                  />
                ),
            },
          ] satisfies readonly AdminTabItem[]
        }
      />
    </div>
  );
}
