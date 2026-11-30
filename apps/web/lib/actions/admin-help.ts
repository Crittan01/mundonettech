"use server";

import { randomUUID } from "node:crypto";

import {
  AdminHelpForbiddenError,
  AdminHelpNotFoundError,
  AdminHelpService,
} from "@mundonettech/db";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { actionError, actionSuccess, closedFormObject, type ActionState } from "@/lib/action-state";
import { getDatabase } from "@/lib/db";
import { AdminAuthorizationError, getAdminSession } from "@/lib/security/admin-auth";
import { getRequestSecurityContext } from "@/lib/security/request-context";

function failure(error: unknown): ActionState {
  if (error instanceof AdminAuthorizationError && error.code === "MFA_STALE") {
    return {
      ...actionError("Confirma tu autenticador antes de marcar novedades como leídas."),
      mfaStale: true,
    };
  }
  if (error instanceof AdminAuthorizationError) {
    return actionError("Tu sesión administrativa no está activa o no tiene permiso.");
  }
  if (error instanceof AdminHelpNotFoundError) {
    return actionError("La novedad solicitada ya no existe.");
  }
  if (error instanceof AdminHelpForbiddenError) {
    return actionError("Esta novedad no está dirigida a tu rol actual.");
  }
  return actionError("No pudimos actualizar el estado de lectura. Inténtalo de nuevo.");
}

export async function markReleaseNoteReadAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const session = await getAdminSession({
      permission: "dashboard:read",
      requireRecentMfa: true,
    });
    const fields = closedFormObject(formData, ["releaseNoteId"]);
    if (!fields) {
      return actionError("El formulario contiene campos inesperados o duplicados.");
    }
    const releaseNoteId = z
      .string()
      .uuid()
      .parse(fields.releaseNoteId ?? "");
    const context = await getRequestSecurityContext();
    await new AdminHelpService(getDatabase()).markReleaseNoteRead(releaseNoteId, {
      actorAdminUserId: session.profile.id,
      ipHash: context.ipHash,
      userAgentHash: context.userAgentHash,
      requestId: randomUUID(),
    });
    revalidatePath("/admin/ayuda");
    revalidatePath("/admin", "layout");
    return actionSuccess("Novedad marcada como leída.");
  } catch (error) {
    return failure(error);
  }
}

export async function markAllReleaseNotesReadAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const session = await getAdminSession({
      permission: "dashboard:read",
      requireRecentMfa: true,
    });
    const fields = closedFormObject(formData, []);
    if (!fields) {
      return actionError("El formulario contiene campos inesperados o duplicados.");
    }
    const context = await getRequestSecurityContext();
    const marked = await new AdminHelpService(getDatabase()).markAllReleaseNotesRead({
      actorAdminUserId: session.profile.id,
      ipHash: context.ipHash,
      userAgentHash: context.userAgentHash,
      requestId: randomUUID(),
    });
    revalidatePath("/admin/ayuda");
    revalidatePath("/admin", "layout");
    return actionSuccess(
      marked > 0
        ? `Se marcaron ${marked} ${marked === 1 ? "novedad" : "novedades"} como leídas.`
        : "No tienes novedades pendientes por leer.",
    );
  } catch (error) {
    return failure(error);
  }
}
