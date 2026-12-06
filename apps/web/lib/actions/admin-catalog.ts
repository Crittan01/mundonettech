"use server";

import { randomUUID } from "node:crypto";

import { isValidEan, isValidGs1 } from "@mundonettech/core";
import {
  AdminActorAuthorizationError,
  CatalogConflictError,
  CatalogNotFoundError,
  CatalogQueryError,
  CatalogService,
  type CatalogProductBaseInput,
  type CatalogVariantInput,
} from "@mundonettech/db";
import {
  ProductMediaNotFoundError,
  ProductMediaService,
  ProductMediaValidationError,
  type ProductMediaAudit,
} from "@mundonettech/media";
import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import {
  actionError,
  actionSuccess,
  closedFormObject,
  formSnapshot,
  formString,
  type ActionState,
} from "@/lib/action-state";
import { getDatabase } from "@/lib/db";
import {
  AdminAuthorizationError,
  getAdminSession,
  type AdminSession,
} from "@/lib/security/admin-auth";
import {
  getRequestSecurityContext,
  type RequestSecurityContext,
} from "@/lib/security/request-context";

const baseSchema = z.object({
  slug: z.string().trim().min(1).max(160),
  name: z.string().trim().min(1).max(200),
  shortDescription: z.string().max(500),
  description: z.string().max(50_000),
  brandId: z.string().uuid(),
  categoryId: z.string().uuid(),
  taxGroupId: z.string().uuid(),
  status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]),
  authenticity: z.enum(["ORIGINAL", "CERTIFIED_COMPATIBLE", "OEM"]),
  retractPolicy: z.enum(["STANDARD", "LEGAL_EXCEPTION_REVIEW"]),
  warrantyMonths: z
    .string()
    .regex(/^[0-9]+$/)
    .max(4),
  seoTitle: z.string().max(200),
  seoDescription: z.string().max(300),
});

function normalizeGs1(value: string): string {
  return value.trim().replace(/[\s-]/g, "");
}

function hasGs1Syntax(value: string, allowedLengths: readonly number[]): boolean {
  const normalized = normalizeGs1(value);
  return (
    normalized === "" || (allowedLengths.includes(normalized.length) && /^[0-9]+$/.test(normalized))
  );
}

const baseFormFields = [
  "slug",
  "name",
  "shortDescription",
  "description",
  "brandId",
  "categoryId",
  "taxGroupId",
  "status",
  "authenticity",
  "retractPolicy",
  "warrantyMonths",
  "trackSerial",
  "seoTitle",
  "seoDescription",
] as const;

const variantFormFields = [
  "sku",
  "priceCents",
  "costCents",
  "compareAtPriceCents",
  "gtin",
  "ean",
  "mpn",
  "weightGrams",
  "lengthMillimeters",
  "widthMillimeters",
  "heightMillimeters",
  "isDefault",
] as const;

const createProductFormFields = [...baseFormFields, ...variantFormFields, "variantStatus"] as const;
const updateProductFormFields = ["productId", ...baseFormFields] as const;
const upsertVariantFormFields = ["productId", "variantId", ...variantFormFields, "status"] as const;

const variantSchema = z.object({
  sku: z.string().trim().min(2).max(64),
  priceCents: z
    .string()
    .regex(/^[0-9]+$/)
    .max(19),
  costCents: z
    .string()
    .regex(/^[0-9]+$/)
    .max(19),
  compareAtPriceCents: z
    .string()
    .regex(/^[0-9]*$/)
    .max(19),
  gtin: z.string().max(32),
  ean: z.string().max(32),
  mpn: z.string().max(64),
  weightGrams: z
    .string()
    .regex(/^[0-9]+$/)
    .max(10),
  lengthMillimeters: z
    .string()
    .regex(/^[0-9]+$/)
    .max(10),
  widthMillimeters: z
    .string()
    .regex(/^[0-9]+$/)
    .max(10),
  heightMillimeters: z
    .string()
    .regex(/^[0-9]+$/)
    .max(10),
  status: z.enum(["ACTIVE", "INACTIVE"]),
});

function formBoolean(formData: FormData, key: string): boolean | null {
  const value = formString(formData, key);
  if (value === "" || value === "false") return false;
  if (value === "on" || value === "true") return true;
  return null;
}

function baseInput(formData: FormData): CatalogProductBaseInput | null {
  const parsed = baseSchema.safeParse({
    slug: formString(formData, "slug"),
    name: formString(formData, "name"),
    shortDescription: formString(formData, "shortDescription"),
    description: formString(formData, "description"),
    brandId: formString(formData, "brandId"),
    categoryId: formString(formData, "categoryId"),
    taxGroupId: formString(formData, "taxGroupId"),
    status: formString(formData, "status"),
    authenticity: formString(formData, "authenticity"),
    retractPolicy: formString(formData, "retractPolicy"),
    warrantyMonths: formString(formData, "warrantyMonths"),
    seoTitle: formString(formData, "seoTitle"),
    seoDescription: formString(formData, "seoDescription"),
  });
  const trackSerial = formBoolean(formData, "trackSerial");
  if (!parsed.success || trackSerial === null) return null;
  return {
    ...parsed.data,
    warrantyMonths: Number(parsed.data.warrantyMonths),
    trackSerial,
  };
}

function variantInput(
  formData: FormData,
  statusField: "status" | "variantStatus" = "status",
): CatalogVariantInput | null {
  const rawStatus =
    statusField === "variantStatus" && formData.has("variantStatus")
      ? formString(formData, "variantStatus")
      : formString(formData, "status");
  const parsed = variantSchema.safeParse({
    sku: formString(formData, "sku"),
    priceCents: formString(formData, "priceCents"),
    costCents: formString(formData, "costCents"),
    compareAtPriceCents: formString(formData, "compareAtPriceCents"),
    gtin: formString(formData, "gtin"),
    ean: formString(formData, "ean"),
    mpn: formString(formData, "mpn"),
    weightGrams: formString(formData, "weightGrams"),
    lengthMillimeters: formString(formData, "lengthMillimeters"),
    widthMillimeters: formString(formData, "widthMillimeters"),
    heightMillimeters: formString(formData, "heightMillimeters"),
    status: rawStatus,
  });
  const variantId = formString(formData, "variantId");
  const isDefault = formBoolean(formData, "isDefault");
  if (
    !parsed.success ||
    isDefault === null ||
    (variantId && !z.string().uuid().safeParse(variantId).success)
  ) {
    return null;
  }
  const normalizedGtin = normalizeGs1(parsed.data.gtin);
  if (
    normalizedGtin !== "" &&
    (!hasGs1Syntax(normalizedGtin, [8, 12, 13, 14, 18]) || !isValidGs1(normalizedGtin))
  ) {
    throw new CatalogQueryError("Invalid GTIN.", "INVALID_GS1");
  }
  const normalizedEan = normalizeGs1(parsed.data.ean);
  if (
    normalizedEan !== "" &&
    (!hasGs1Syntax(normalizedEan, [8, 13]) || !isValidEan(normalizedEan))
  ) {
    throw new CatalogQueryError("Invalid EAN.", "INVALID_EAN");
  }
  return {
    ...parsed.data,
    gtin: normalizedGtin,
    ean: normalizedEan,
    ...(variantId ? { id: variantId } : {}),
    weightGrams: Number(parsed.data.weightGrams),
    lengthMillimeters: Number(parsed.data.lengthMillimeters),
    widthMillimeters: Number(parsed.data.widthMillimeters),
    heightMillimeters: Number(parsed.data.heightMillimeters),
    isDefault,
  };
}

const catalogSnapshotFields = new Set([
  "productId",
  "variantId",
  "slug",
  "name",
  "shortDescription",
  "description",
  "brandId",
  "categoryId",
  "taxGroupId",
  "status",
  "variantStatus",
  "authenticity",
  "retractPolicy",
  "warrantyMonths",
  "trackSerial",
  "seoTitle",
  "seoDescription",
  "sku",
  "priceCents",
  "compareAtPriceCents",
  "gtin",
  "ean",
  "mpn",
  "weightGrams",
  "lengthMillimeters",
  "widthMillimeters",
  "heightMillimeters",
  "isDefault",
  "attributeId",
  "attributeValueId",
  "value",
  "deviceId",
  "fit",
  "notes",
  "altText",
  "mediaId",
  "position",
  "displayFit",
  "displayScale",
  "focalXPercent",
  "focalYPercent",
  "locationId",
  "onHand",
  "safetyStock",
  "note",
]);

function catalogSnapshot(formData: FormData): Record<string, string> {
  return Object.fromEntries(
    Object.entries(formSnapshot(formData)).filter(([key]) => catalogSnapshotFields.has(key)),
  );
}

function mutationMessage(error: unknown, values: Record<string, string>): ActionState {
  if (error instanceof AdminAuthorizationError && error.code === "MFA_STALE") {
    return {
      ...actionError("Confirma tu autenticador antes de guardar este cambio.", values),
      mfaStale: true,
    };
  }
  if (error instanceof AdminAuthorizationError || error instanceof AdminActorAuthorizationError) {
    return actionError("Tu sesión no está autorizada para modificar el catálogo.", values);
  }
  if (error instanceof CatalogConflictError) {
    if (error.code === "SERIAL_TRACKING_LOCKED") {
      return actionError(
        "No puedes ajustar ni cambiar el control por serial/IMEI porque este producto usa inventario serializado.",
        values,
      );
    }
    if (error.code === "STOCK_BELOW_COMMITTED") {
      return actionError(
        "El stock físico no puede ser menor a las unidades ya comprometidas en pedidos.",
        values,
      );
    }
    if (error.code === "INVENTORY_LIFECYCLE_LOCKED") {
      return actionError(
        error.message.includes("Archived products")
          ? "No puedes ajustar existencias directas en un producto archivado."
          : "No puedes archivar un registro con stock activo, unidades serializadas u órdenes de compra abiertas.",
        values,
      );
    }
    return actionError(
      "El slug, SKU, GTIN, EAN o atributo ya pertenece a otro registro activo.",
      values,
    );
  }
  if (error instanceof CatalogNotFoundError) {
    return actionError("El registro solicitado ya no existe. Recarga la página.", values);
  }
  if (error instanceof CatalogQueryError) {
    switch (error.code) {
      case "INVALID_LOCATION":
        return actionError(
          "Solo puedes ajustar existencias directas en bodegas principales o sedes de recogida.",
          values,
        );
      case "INVALID_GS1":
        return actionError(
          "El código GTIN no es válido. Verifica la longitud (8, 12, 13, 14 o 18 dígitos) y su dígito de control GS1.",
          values,
        );
      case "INVALID_EAN":
        return actionError(
          "El código EAN debe tener 8 o 13 dígitos con dígito de control GS1 válido.",
          values,
        );
      case "INVALID_SKU":
        return actionError(
          "El SKU debe tener entre 2 y 64 caracteres alfanuméricos (A-Z, 0-9, punto, guion o guion bajo).",
          values,
        );
      case "INVALID_MONEY":
        return actionError(
          "Revisa los montos en pesos colombianos: deben ser valores no negativos con máximo dos decimales y el precio anterior no puede ser menor que el precio vigente.",
          values,
        );
      case "INVALID_SLUG":
        return actionError(
          "El slug solo admite letras minúsculas, números y guiones simples sin espacios.",
          values,
        );
      case "INVALID_ATTRIBUTE":
        return actionError(
          "El valor del atributo no coincide con el tipo esperado (texto, entero, decimal, booleano, URL https o JSON).",
          values,
        );
      case "INACTIVE_DEFAULT":
        return actionError(
          error.message.includes("initial variant")
            ? "La variante inicial debe marcarse como principal."
            : "Una variante inactiva no puede marcarse como principal.",
          values,
        );
      case "NO_ACTIVE_VARIANT":
        return actionError(
          "Un producto activo debe conservar al menos una variante activa.",
          values,
        );
      default:
        return actionError(
          "Revisa los campos, las referencias seleccionadas y la configuración del producto.",
          values,
        );
    }
  }
  return actionError(
    "No pudimos guardar el cambio. Inténtalo de nuevo sin perder los datos del formulario.",
    values,
  );
}

async function invalidateCatalog(options: {
  productId: string;
  slug?: string;
  previousSlug?: string;
  includeReviews?: boolean;
  previousCategoryId?: string;
  previousBrandId?: string;
}): Promise<void> {
  updateTag("catalog");
  updateTag("storefront:catalog");
  updateTag("storefront:header");
  updateTag("storefront:footer");
  updateTag("catalog:search");
  updateTag("catalog:compare");
  updateTag("catalog:cms-grid");
  updateTag("merchant-feed");
  updateTag("meta-catalog-feed");
  updateTag("seo");
  updateTag("sitemap");
  if (options.slug) {
    updateTag(`catalog:product:${options.slug}`);
    updateTag(`product:${options.slug}`);
    if (options.includeReviews) updateTag(`reviews:${options.slug}`);
  }
  if (options.previousSlug && options.previousSlug !== options.slug) {
    updateTag(`catalog:product:${options.previousSlug}`);
    updateTag(`product:${options.previousSlug}`);
    if (options.includeReviews) updateTag(`reviews:${options.previousSlug}`);
  }
  const db = getDatabase();
  const hasProductLookup = typeof db?.product?.findUnique === "function";
  const hasCategoryLookup = typeof db?.category?.findUnique === "function";
  const hasBrandLookup = typeof db?.brand?.findUnique === "function";
  const [productRelations, previousCategory, previousBrand] = await Promise.all([
    hasProductLookup
      ? db.product.findUnique({
          where: { id: options.productId },
          select: {
            category: { select: { slug: true } },
            brand: { select: { slug: true } },
          },
        })
      : Promise.resolve(null),
    options.previousCategoryId && hasCategoryLookup
      ? db.category.findUnique({
          where: { id: options.previousCategoryId },
          select: { slug: true },
        })
      : Promise.resolve(null),
    options.previousBrandId && hasBrandLookup
      ? db.brand.findUnique({
          where: { id: options.previousBrandId },
          select: { slug: true },
        })
      : Promise.resolve(null),
  ]);
  for (const catSlug of new Set(
    [productRelations?.category.slug, previousCategory?.slug].filter(Boolean) as string[],
  )) {
    updateTag(`category:${catSlug}`);
  }
  for (const brandSlug of new Set(
    [productRelations?.brand.slug, previousBrand?.slug].filter(Boolean) as string[],
  )) {
    updateTag(`brand:${brandSlug}`);
  }
  updateTag("storefront:home");
  revalidatePath("/admin/catalogo");
  revalidatePath("/admin/categorias");
  revalidatePath("/admin/inventario");
  revalidatePath(`/admin/catalogo/${options.productId}`);
}

export async function createCatalogProductAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = catalogSnapshot(formData);
  let createdId: string;
  try {
    const session = await getAdminSession({ permission: "catalog:write", requireRecentMfa: true });
    if (!closedFormObject(formData, createProductFormFields)) {
      return actionError(
        "Completa correctamente los campos obligatorios del producto y su variante inicial.",
        values,
      );
    }
    const product = baseInput(formData);
    const variant = variantInput(formData, "variantStatus");
    if (!product || !variant) {
      return actionError(
        "Completa correctamente los campos obligatorios del producto y su variante inicial.",
        values,
      );
    }
    const context = await getRequestSecurityContext();
    const created = await new CatalogService(getDatabase()).createProduct(
      { ...product, variant },
      {
        actorAdminUserId: session.profile.id,
        requestId: randomUUID(),
        ipHash: context.ipHash,
        userAgentHash: context.userAgentHash,
      },
    );
    await invalidateCatalog({ productId: created.id, slug: created.slug });
    createdId = created.id;
  } catch (error) {
    return mutationMessage(error, values);
  }
  redirect(`/admin/catalogo/${createdId}?created=1`);
}

export async function updateCatalogProductAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = catalogSnapshot(formData);
  try {
    const session = await getAdminSession({ permission: "catalog:write", requireRecentMfa: true });
    if (!closedFormObject(formData, updateProductFormFields)) {
      return actionError("Los datos del producto no son válidos.", values);
    }
    const product = baseInput(formData);
    const productId = formString(formData, "productId");
    if (!product || !z.string().uuid().safeParse(productId).success) {
      return actionError("Los datos del producto no son válidos.", values);
    }
    const context = await getRequestSecurityContext();
    const previousProduct = await getDatabase().product.findUnique({
      where: { id: productId },
      select: { categoryId: true, brandId: true },
    });
    const updated = await new CatalogService(getDatabase()).updateProduct(productId, product, {
      actorAdminUserId: session.profile.id,
      requestId: randomUUID(),
      ipHash: context.ipHash,
      userAgentHash: context.userAgentHash,
    });
    await invalidateCatalog({
      productId,
      slug: updated.slug,
      previousSlug: updated.previousSlug,
      includeReviews: true,
      ...(previousProduct
        ? {
            previousCategoryId: previousProduct.categoryId,
            previousBrandId: previousProduct.brandId,
          }
        : {}),
    });
    return actionSuccess("Producto actualizado y cambio registrado en auditoría.");
  } catch (error) {
    return mutationMessage(error, values);
  }
}

export async function upsertCatalogVariantAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = catalogSnapshot(formData);
  try {
    const session = await getAdminSession({ permission: "catalog:write", requireRecentMfa: true });
    if (!closedFormObject(formData, upsertVariantFormFields)) {
      return actionError("Los datos de la variante no son válidos.", values);
    }
    const variant = variantInput(formData);
    const productId = formString(formData, "productId");
    if (!variant || !z.string().uuid().safeParse(productId).success) {
      return actionError("Los datos de la variante no son válidos.", values);
    }
    const context = await getRequestSecurityContext();
    const saved = await new CatalogService(getDatabase()).upsertVariant(productId, variant, {
      actorAdminUserId: session.profile.id,
      requestId: randomUUID(),
      ipHash: context.ipHash,
      userAgentHash: context.userAgentHash,
    });
    await invalidateCatalog({ productId, slug: saved.slug });
    return actionSuccess("Variante guardada y cambio registrado en auditoría.");
  } catch (error) {
    return mutationMessage(error, values);
  }
}

export async function upsertCatalogAttributeAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = catalogSnapshot(formData);
  try {
    const session = await getAdminSession({ permission: "catalog:write", requireRecentMfa: true });
    const raw = closedFormObject(formData, [
      "productId",
      "attributeId",
      "attributeValueId",
      "value",
    ]);
    if (!raw) {
      return actionError("Selecciona un atributo técnico e ingresa un valor válido.", values);
    }
    const productId = raw.productId ?? "";
    const attributeId = raw.attributeId ?? "";
    const attributeValueId = raw.attributeValueId ?? "";
    const value = raw.value ?? "";
    if (
      !z.string().uuid().safeParse(productId).success ||
      !z.string().uuid().safeParse(attributeId).success ||
      (attributeValueId && !z.string().uuid().safeParse(attributeValueId).success) ||
      !value.trim() ||
      value.length > 100_000
    ) {
      return actionError("Selecciona un atributo técnico e ingresa un valor válido.", values);
    }
    const context = await getRequestSecurityContext();
    const saved = await new CatalogService(getDatabase()).upsertProductAttribute(
      productId,
      {
        ...(attributeValueId ? { id: attributeValueId } : {}),
        attributeId,
        value,
      },
      {
        actorAdminUserId: session.profile.id,
        requestId: randomUUID(),
        ipHash: context.ipHash,
        userAgentHash: context.userAgentHash,
      },
    );
    await invalidateCatalog({ productId, slug: saved.slug });
    return actionSuccess("Atributo técnico guardado y registrado en auditoría.");
  } catch (error) {
    return mutationMessage(error, values);
  }
}

export async function removeCatalogAttributeAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = catalogSnapshot(formData);
  try {
    const session = await getAdminSession({ permission: "catalog:write", requireRecentMfa: true });
    const raw = closedFormObject(formData, ["productId", "attributeValueId"]);
    const productId = raw?.productId ?? "";
    const attributeValueId = raw?.attributeValueId ?? "";
    if (
      !raw ||
      !z.string().uuid().safeParse(productId).success ||
      !z.string().uuid().safeParse(attributeValueId).success
    ) {
      return actionError("El atributo seleccionado no es válido.", values);
    }
    const context = await getRequestSecurityContext();
    const removed = await new CatalogService(getDatabase()).removeProductAttribute(
      productId,
      attributeValueId,
      {
        actorAdminUserId: session.profile.id,
        requestId: randomUUID(),
        ipHash: context.ipHash,
        userAgentHash: context.userAgentHash,
      },
    );
    await invalidateCatalog({ productId, slug: removed.slug });
    return actionSuccess("Atributo eliminado y registrado en auditoría.");
  } catch (error) {
    return mutationMessage(error, values);
  }
}

export async function upsertCatalogCompatibilityAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = catalogSnapshot(formData);
  try {
    const session = await getAdminSession({ permission: "catalog:write", requireRecentMfa: true });
    const raw = closedFormObject(formData, ["productId", "deviceId", "fit", "notes"]);
    const parsed = z
      .object({
        productId: z.string().uuid(),
        deviceId: z.string().uuid(),
        fit: z.enum(["EXACT", "ADAPTER", "NOT_COMPATIBLE"]),
        notes: z.string().max(500),
      })
      .strict()
      .safeParse({
        productId: raw?.productId ?? "",
        deviceId: raw?.deviceId ?? "",
        fit: raw?.fit ?? "",
        notes: raw?.notes ?? "",
      });
    if (!raw || !parsed.success) {
      return actionError("Selecciona un dispositivo y el tipo de ajuste.", values);
    }
    const context = await getRequestSecurityContext();
    const saved = await new CatalogService(getDatabase()).upsertProductCompatibility(
      parsed.data.productId,
      {
        deviceId: parsed.data.deviceId,
        fit: parsed.data.fit,
        ...(parsed.data.notes ? { notes: parsed.data.notes } : {}),
      },
      {
        actorAdminUserId: session.profile.id,
        requestId: randomUUID(),
        ipHash: context.ipHash,
        userAgentHash: context.userAgentHash,
      },
    );
    await invalidateCatalog({ productId: parsed.data.productId, slug: saved.slug });
    return actionSuccess("Compatibilidad guardada y registrada en auditoría.");
  } catch (error) {
    return mutationMessage(error, values);
  }
}

export async function removeCatalogCompatibilityAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = catalogSnapshot(formData);
  try {
    const session = await getAdminSession({ permission: "catalog:write", requireRecentMfa: true });
    const raw = closedFormObject(formData, ["productId", "compatibilityId"]);
    const productId = raw?.productId ?? "";
    const compatibilityId = raw?.compatibilityId ?? "";
    if (
      !raw ||
      !z.string().uuid().safeParse(productId).success ||
      !z.string().uuid().safeParse(compatibilityId).success
    ) {
      return actionError("El vínculo de compatibilidad no es válido.", values);
    }
    const context = await getRequestSecurityContext();
    const removed = await new CatalogService(getDatabase()).removeProductCompatibility(
      productId,
      compatibilityId,
      {
        actorAdminUserId: session.profile.id,
        requestId: randomUUID(),
        ipHash: context.ipHash,
        userAgentHash: context.userAgentHash,
      },
    );
    await invalidateCatalog({ productId, slug: removed.slug });
    return actionSuccess("Compatibilidad eliminada y registrada en auditoría.");
  } catch (error) {
    return mutationMessage(error, values);
  }
}

async function authorizeMediaMutation(): Promise<{
  session: AdminSession;
  request: RequestSecurityContext;
}> {
  const session = await getAdminSession({ permission: "catalog:write", requireRecentMfa: true });
  return { session, request: await getRequestSecurityContext() };
}

function mediaAudit(session: AdminSession, request: RequestSecurityContext): ProductMediaAudit {
  return {
    actorAdminUserId: session.profile.id,
    requestId: randomUUID(),
    ipHash: request.ipHash,
    userAgentHash: request.userAgentHash,
  };
}

function mediaMutationError(error: unknown, values: Record<string, string>): ActionState {
  if (error instanceof AdminAuthorizationError && error.code === "MFA_STALE") {
    return {
      ...actionError("Confirma tu autenticador antes de modificar los medios.", values),
      mfaStale: true,
    };
  }
  if (error instanceof AdminAuthorizationError || error instanceof AdminActorAuthorizationError) {
    return actionError("Tu sesión no está autorizada para modificar el catálogo.", values);
  }
  if (error instanceof ProductMediaNotFoundError) {
    return actionError(
      "El producto, la variante o el medio ya no están disponibles. Recarga la página.",
      values,
    );
  }
  if (error instanceof ProductMediaValidationError || error instanceof z.ZodError) {
    if (error instanceof Error && /position/i.test(error.message)) {
      return actionError("La posición debe estar dentro del rango de medios activos.", values);
    }
    if (error instanceof Error && /Alt text/i.test(error.message)) {
      return actionError(
        "Escribe un texto alternativo descriptivo, sin HTML ni caracteres de control.",
        values,
      );
    }
    if (error instanceof Error && /display|scale|focal/i.test(error.message)) {
      return actionError(
        "Revisa el ajuste de encuadre: escala entre 70 % y 150 % y posición X/Y entre 0 % y 100 %.",
        values,
      );
    }
    return actionError("Revisa el texto alternativo, el orden y el encuadre del medio.", values);
  }
  return actionError(
    "No pudimos actualizar el medio. Recarga la página e inténtalo de nuevo.",
    values,
  );
}

export async function updateCatalogMediaAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = catalogSnapshot(formData);
  try {
    const { session, request } = await authorizeMediaMutation();
    const raw = closedFormObject(formData, [
      "productId",
      "mediaId",
      "altText",
      "position",
      "displayFit",
      "displayScale",
      "focalXPercent",
      "focalYPercent",
    ]);
    if (!raw) {
      throw new ProductMediaValidationError("Invalid form payload.");
    }
    const productId = raw.productId ?? "";
    const mediaId = raw.mediaId ?? "";
    const position = raw.position ?? "";
    if (!/^[0-9]{1,10}$/.test(position)) {
      throw new ProductMediaValidationError("Invalid position.");
    }
    const parsedPosition = Number(position);
    if (!Number.isSafeInteger(parsedPosition) || parsedPosition > 2_147_483_647) {
      throw new ProductMediaValidationError("Invalid position.");
    }

    let displayFit: "CONTAIN" | "COVER" | undefined;
    if (raw.displayFit !== undefined) {
      if (raw.displayFit !== "CONTAIN" && raw.displayFit !== "COVER") {
        throw new ProductMediaValidationError("Invalid display fit.");
      }
      displayFit = raw.displayFit;
    }

    let displayScale: number | undefined;
    if (raw.displayScale !== undefined) {
      if (!/^[0-9]{2,3}$/.test(raw.displayScale)) {
        throw new ProductMediaValidationError("Invalid display scale.");
      }
      const parsedScale = Number(raw.displayScale);
      if (!Number.isSafeInteger(parsedScale) || parsedScale < 70 || parsedScale > 150) {
        throw new ProductMediaValidationError("Invalid display scale.");
      }
      displayScale = parsedScale;
    }

    const parseFocalPercent = (
      rawValue: string | undefined,
      label: "focalX" | "focalY",
    ): number | null | undefined => {
      if (rawValue === undefined) return undefined;
      if (rawValue === "") return null;
      if (!/^[0-9]{1,3}$/.test(rawValue)) {
        throw new ProductMediaValidationError(`Invalid ${label}.`);
      }
      const parsedPercent = Number(rawValue);
      if (!Number.isSafeInteger(parsedPercent) || parsedPercent < 0 || parsedPercent > 100) {
        throw new ProductMediaValidationError(`Invalid ${label}.`);
      }
      return Math.round((parsedPercent / 100) * 1000) / 1000;
    };

    const focalX = parseFocalPercent(raw.focalXPercent, "focalX");
    const focalY = parseFocalPercent(raw.focalYPercent, "focalY");

    const result = await new ProductMediaService(getDatabase(), null).update(
      z.string().uuid().parse(productId),
      z.string().uuid().parse(mediaId),
      {
        altText: (raw.altText ?? "").trim(),
        position: parsedPosition,
        ...(displayFit !== undefined ? { displayFit } : {}),
        ...(displayScale !== undefined ? { displayScale } : {}),
        ...(focalX !== undefined ? { focalX } : {}),
        ...(focalY !== undefined ? { focalY } : {}),
      },
      mediaAudit(session, request),
    );
    await invalidateCatalog({ productId, slug: result.slug });
    return actionSuccess("Texto alternativo, orden y encuadre actualizados en el catálogo.");
  } catch (error) {
    return mediaMutationError(error, values);
  }
}

export async function archiveCatalogMediaAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = catalogSnapshot(formData);
  let productId = "";
  try {
    const { session, request } = await authorizeMediaMutation();
    const raw = closedFormObject(formData, ["productId", "mediaId"]);
    if (!raw) {
      throw new ProductMediaValidationError("Invalid form payload.");
    }
    productId = z
      .string()
      .uuid()
      .parse(raw.productId ?? "");
    const result = await new ProductMediaService(getDatabase(), null).archive(
      productId,
      z
        .string()
        .uuid()
        .parse(raw.mediaId ?? ""),
      mediaAudit(session, request),
    );
    await invalidateCatalog({ productId, slug: result.slug });
  } catch (error) {
    return mediaMutationError(error, values);
  }
  redirect(`/admin/catalogo/${productId}?mediaArchived=1#admin-product-media`);
}

const stockAdjustmentSchema = z
  .object({
    productId: z.string().uuid(),
    variantId: z.string().uuid(),
    locationId: z.string().uuid(),
    onHand: z.string().regex(/^(?:0|[1-9][0-9]{0,6})$/),
    safetyStock: z.string().regex(/^(?:0|[1-9][0-9]{0,6})$/),
    note: z.string().max(240).optional(),
  })
  .strict();

export async function adjustCatalogVariantStockAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = catalogSnapshot(formData);
  try {
    const session = await getAdminSession({ permission: "catalog:write", requireRecentMfa: true });
    const raw = closedFormObject(formData, [
      "productId",
      "variantId",
      "locationId",
      "onHand",
      "safetyStock",
      "note",
    ]);
    const parsed = stockAdjustmentSchema.safeParse(raw);
    if (!parsed.success) {
      return actionError("Ingresa cantidades enteras válidas para stock físico y colchón.", values);
    }
    const onHand = Number.parseInt(parsed.data.onHand, 10);
    const safetyStock = Number.parseInt(parsed.data.safetyStock, 10);
    if (
      !Number.isInteger(onHand) ||
      onHand < 0 ||
      onHand > 1_000_000 ||
      !Number.isInteger(safetyStock) ||
      safetyStock < 0 ||
      safetyStock > 1_000_000
    ) {
      return actionError("Las cantidades deben estar entre 0 y 1.000.000 unidades.", values);
    }
    const context = await getRequestSecurityContext();
    const updated = await new CatalogService(getDatabase()).adjustVariantStock(
      {
        productId: parsed.data.productId,
        variantId: parsed.data.variantId,
        locationId: parsed.data.locationId,
        onHand,
        safetyStock,
        ...(parsed.data.note?.trim() ? { note: parsed.data.note.trim() } : {}),
      },
      {
        actorAdminUserId: session.profile.id,
        requestId: randomUUID(),
        ipHash: context.ipHash,
        userAgentHash: context.userAgentHash,
      },
    );
    updateTag("catalog:inventory");
    await invalidateCatalog({ productId: updated.productId, slug: updated.slug });
    return actionSuccess(
      `Inventario actualizado: ${updated.available} disponibles (${updated.onHand} físicos, colchón ${updated.safetyStock}).`,
    );
  } catch (error) {
    return mutationMessage(error, values);
  }
}
