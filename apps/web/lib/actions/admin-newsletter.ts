"use server";

import { randomUUID } from "node:crypto";

import { AdminActorAuthorizationError, NewsletterError } from "@mundonettech/db";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  actionError,
  actionSuccess,
  formEntries,
  formString,
  type ActionState,
} from "@/lib/action-state";
import { newsletterService } from "@/lib/newsletter";
import { AdminAuthorizationError, getAdminSession } from "@/lib/security/admin-auth";
import { getRequestSecurityContext } from "@/lib/security/request-context";

function assertClosedForm(formData: FormData, allowedFields: readonly string[]): void {
  const shape: Record<string, z.ZodOptional<z.ZodString>> = {};
  const values: Record<string, string> = {};
  for (const field of allowedFields) shape[field] = z.string().optional();
  for (const [key, value] of formEntries(formData)) {
    if (typeof value !== "string" || Object.hasOwn(values, key)) {
      throw new TypeError("Form fields must be unique strings.");
    }
    values[key] = value;
  }
  z.object(shape).strict().parse(values);
}

export async function unsubscribeNewsletterSubscriberAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const session = await getAdminSession({
      permission: "crm:write",
      requireRecentMfa: true,
    });
    assertClosedForm(formData, ["contactId"]);
    const contactId = z.string().uuid().parse(formString(formData, "contactId"));
    const context = await getRequestSecurityContext();
    const result = await newsletterService().unsubscribeByAdmin({
      contactId,
      audit: {
        actorAdminUserId: session.profile.id,
        requestId: randomUUID(),
        ipHash: context.ipHash,
        userAgentHash: context.userAgentHash,
      },
    });
    revalidatePath("/admin/newsletter");
    return actionSuccess(
      result.replayed
        ? "El suscriptor ya estaba dado de baja."
        : "Baja del boletín registrada con auditoría y supresión duradera.",
    );
  } catch (error) {
    if (error instanceof AdminAuthorizationError) {
      if (error.code === "MFA_STALE") {
        return {
          ...actionError("Confirma tu código TOTP reciente antes de registrar una baja."),
          mfaStale: true,
        };
      }
      return actionError("No tienes permisos suficientes para esta acción.");
    }
    if (error instanceof AdminActorAuthorizationError) {
      return actionError("No tienes permisos suficientes para esta acción.");
    }
    if (error instanceof NewsletterError) {
      if (error.code === "FORBIDDEN") {
        return actionError("No tienes permisos suficientes para esta acción.");
      }
      if (error.code === "NOT_FOUND") {
        return actionError("El suscriptor ya no está disponible.");
      }
      return actionError("No pudimos procesar la baja del suscriptor.");
    }
    return actionError("Solicitud inválida. Inténtalo nuevamente.");
  }
}
