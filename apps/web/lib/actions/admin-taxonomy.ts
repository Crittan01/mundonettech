"use server";

import { randomUUID } from "node:crypto";

import {
  AdminActorAuthorizationError,
  CatalogConflictError,
  CatalogNotFoundError,
  CatalogQueryError,
  CatalogService,
} from "@mundonettech/db";
import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";

import {
  actionError,
  actionSuccess,
  closedFormObject,
  formSnapshot,
  type ActionState,
} from "@/lib/action-state";
import { getDatabase } from "@/lib/db";
import { AdminAuthorizationError, getAdminSession } from "@/lib/security/admin-auth";
import { getRequestSecurityContext } from "@/lib/security/request-context";

const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const createCategoryFields = ["name", "slug", "description", "parentId", "position"] as const;
const updateCategoryFields = [
  "categoryId",
  "name",
  "slug",
  "description",
  "parentId",
  "position",
] as const;
const archiveCategoryFields = ["categoryId"] as const;
const createBrandFields = ["name", "slug", "description"] as const;
const updateBrandFields = ["brandId", "name", "slug", "description"] as const;
const archiveBrandFields = ["brandId"] as const;

const categorySchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().toLowerCase().min(2).max(120).regex(slugRegex),
  description: z.string().trim().max(500),
  parentId: z.string().trim(),
  position: z
    .string()
    .trim()
    .regex(/^[0-9]{1,6}$/),
});

const brandSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().toLowerCase().min(2).max(120).regex(slugRegex),
  description: z.string().trim().max(500),
});

function revalidateTaxonomy(options: {
  readonly categorySlugs?: readonly string[];
  readonly brandSlugs?: readonly string[];
}): void {
  updateTag("catalog");
  updateTag("storefront:catalog");
  updateTag("storefront:home");
  updateTag("storefront:header");
  updateTag("storefront:footer");
  updateTag("catalog:search");
  updateTag("catalog:compare");
  updateTag("catalog:cms-grid");
  updateTag("merchant-feed");
  updateTag("meta-catalog-feed");
  updateTag("sitemap");
  for (const slug of new Set(options.categorySlugs ?? [])) {
    if (slug) updateTag(`category:${slug}`);
  }
  for (const slug of new Set(options.brandSlugs ?? [])) {
    if (slug) updateTag(`brand:${slug}`);
  }
  revalidatePath("/");
  revalidatePath("/productos");
  revalidatePath("/admin/categorias");
  revalidatePath("/admin/catalogo");
  revalidatePath("/admin/catalogo/nuevo");
  revalidatePath("/admin/catalogo/[id]", "page");
}

async function taxonomyAudit() {
  const session = await getAdminSession({ permission: "catalog:write", requireRecentMfa: true });
  const context = await getRequestSecurityContext();
  return {
    actorAdminUserId: session.profile.id,
    ipHash: context.ipHash,
    userAgentHash: context.userAgentHash,
    requestId: randomUUID(),
  };
}

function taxonomyFailure(error: unknown, values: Record<string, string>): ActionState {
  if (error instanceof AdminAuthorizationError && error.code === "MFA_STALE") {
    return {
      ...actionError("Confirma tu autenticador antes de modificar categorías o marcas.", values),
      mfaStale: true,
    };
  }
  if (error instanceof AdminAuthorizationError || error instanceof AdminActorAuthorizationError) {
    return actionError("Tu sesión no tiene permiso para administrar categorías ni marcas.", values);
  }
  if (error instanceof CatalogNotFoundError) {
    return actionError("El registro seleccionado ya no existe o fue archivado.", values);
  }
  if (error instanceof CatalogConflictError) {
    switch (error.code) {
      case "DUPLICATE_IDENTITY":
        return actionError(
          "Ya existe un registro activo con ese slug. Elige otro distinto.",
          values,
        );
      case "CATEGORY_HAS_DESCENDANTS":
        return actionError(
          "No puedes archivar una categoría que todavía tiene subcategorías activas.",
          values,
        );
      case "CATEGORY_HAS_PRODUCTS":
        return actionError(
          "No puedes archivar una categoría mientras tenga productos activos asignados.",
          values,
        );
      case "CATEGORY_SUBTREE_MOVE":
        return actionError(
          "Mueve primero las subcategorías hijas antes de cambiar la categoría padre.",
          values,
        );
      case "CATEGORY_INVALID_PARENT":
        return actionError(
          "La categoría padre elegida no es válida o genera un ciclo en la jerarquía.",
          values,
        );
      case "BRAND_IN_USE":
        return actionError(
          "No puedes archivar una marca mientras tenga productos o dispositivos de compatibilidad activos.",
          values,
        );
      default:
        return actionError(
          "No pudimos completar el cambio por una restricción de catálogo.",
          values,
        );
    }
  }
  if (error instanceof CatalogQueryError || error instanceof z.ZodError) {
    return actionError(
      "Revisa nombre, slug en minúsculas (solo letras, números y guiones) y orden entero.",
      values,
    );
  }
  return actionError("No pudimos guardar los cambios. Recarga e inténtalo de nuevo.", values);
}

export async function createCategoryAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = formSnapshot(formData, createCategoryFields);
  try {
    const audit = await taxonomyAudit();
    const fields = closedFormObject(formData, createCategoryFields);
    if (!fields) {
      return actionError("El formulario contiene campos inesperados o duplicados.", values);
    }
    const parsed = categorySchema.parse({
      name: fields.name ?? "",
      slug: fields.slug ?? "",
      description: fields.description ?? "",
      parentId: fields.parentId ?? "",
      position: (fields.position ?? "").trim() || "0",
    });
    const parentId = parsed.parentId ? z.string().uuid().parse(parsed.parentId) : null;
    const created = await new CatalogService(getDatabase()).createCategory(
      {
        name: parsed.name,
        slug: parsed.slug,
        ...(parsed.description ? { description: parsed.description } : {}),
        parentId,
        position: Number.parseInt(parsed.position, 10),
      },
      audit,
    );
    revalidateTaxonomy({ categorySlugs: [created.slug] });
    return actionSuccess(`Categoría «${created.name}» creada correctamente.`);
  } catch (error) {
    return taxonomyFailure(error, values);
  }
}

export async function updateCategoryAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = formSnapshot(formData, updateCategoryFields);
  try {
    const audit = await taxonomyAudit();
    const fields = closedFormObject(formData, updateCategoryFields);
    if (!fields) {
      return actionError("El formulario contiene campos inesperados o duplicados.", values);
    }
    const categoryId = z
      .string()
      .uuid()
      .parse((fields.categoryId ?? "").trim());
    const parsed = categorySchema.parse({
      name: fields.name ?? "",
      slug: fields.slug ?? "",
      description: fields.description ?? "",
      parentId: fields.parentId ?? "",
      position: (fields.position ?? "").trim() || "0",
    });
    const parentId = parsed.parentId ? z.string().uuid().parse(parsed.parentId) : null;
    const result = await new CatalogService(getDatabase()).updateCategory(
      categoryId,
      {
        name: parsed.name,
        slug: parsed.slug,
        ...(parsed.description ? { description: parsed.description } : {}),
        parentId,
        position: Number.parseInt(parsed.position, 10),
      },
      audit,
    );
    revalidateTaxonomy({ categorySlugs: [result.previousSlug, result.category.slug] });
    return actionSuccess(`Categoría «${result.category.name}» actualizada.`);
  } catch (error) {
    return taxonomyFailure(error, values);
  }
}

export async function archiveCategoryAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = formSnapshot(formData, archiveCategoryFields);
  try {
    const audit = await taxonomyAudit();
    const fields = closedFormObject(formData, archiveCategoryFields);
    if (!fields) {
      return actionError("El formulario contiene campos inesperados o duplicados.", values);
    }
    const categoryId = z
      .string()
      .uuid()
      .parse((fields.categoryId ?? "").trim());
    const archived = await new CatalogService(getDatabase()).archiveCategory(categoryId, audit);
    revalidateTaxonomy({ categorySlugs: [archived.slug] });
    return actionSuccess("Categoría archivada.");
  } catch (error) {
    return taxonomyFailure(error, values);
  }
}

export async function createBrandAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = formSnapshot(formData, createBrandFields);
  try {
    const audit = await taxonomyAudit();
    const fields = closedFormObject(formData, createBrandFields);
    if (!fields) {
      return actionError("El formulario contiene campos inesperados o duplicados.", values);
    }
    const parsed = brandSchema.parse({
      name: fields.name ?? "",
      slug: fields.slug ?? "",
      description: fields.description ?? "",
    });
    const created = await new CatalogService(getDatabase()).createBrand(
      {
        name: parsed.name,
        slug: parsed.slug,
        ...(parsed.description ? { description: parsed.description } : {}),
      },
      audit,
    );
    revalidateTaxonomy({ brandSlugs: [created.slug] });
    return actionSuccess(`Marca «${created.name}» creada correctamente.`);
  } catch (error) {
    return taxonomyFailure(error, values);
  }
}

export async function updateBrandAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = formSnapshot(formData, updateBrandFields);
  try {
    const audit = await taxonomyAudit();
    const fields = closedFormObject(formData, updateBrandFields);
    if (!fields) {
      return actionError("El formulario contiene campos inesperados o duplicados.", values);
    }
    const brandId = z
      .string()
      .uuid()
      .parse((fields.brandId ?? "").trim());
    const parsed = brandSchema.parse({
      name: fields.name ?? "",
      slug: fields.slug ?? "",
      description: fields.description ?? "",
    });
    const result = await new CatalogService(getDatabase()).updateBrand(
      brandId,
      {
        name: parsed.name,
        slug: parsed.slug,
        ...(parsed.description ? { description: parsed.description } : {}),
      },
      audit,
    );
    revalidateTaxonomy({ brandSlugs: [result.previousSlug, result.brand.slug] });
    return actionSuccess(`Marca «${result.brand.name}» actualizada.`);
  } catch (error) {
    return taxonomyFailure(error, values);
  }
}

export async function archiveBrandAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = formSnapshot(formData, archiveBrandFields);
  try {
    const audit = await taxonomyAudit();
    const fields = closedFormObject(formData, archiveBrandFields);
    if (!fields) {
      return actionError("El formulario contiene campos inesperados o duplicados.", values);
    }
    const brandId = z
      .string()
      .uuid()
      .parse((fields.brandId ?? "").trim());
    const archived = await new CatalogService(getDatabase()).archiveBrand(brandId, audit);
    revalidateTaxonomy({ brandSlugs: [archived.slug] });
    return actionSuccess("Marca archivada.");
  } catch (error) {
    return taxonomyFailure(error, values);
  }
}
