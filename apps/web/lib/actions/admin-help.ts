"use server";

import { randomUUID } from "node:crypto";

import {
  AdminHelpForbiddenError,
  AdminHelpNotFoundError,
  AdminHelpService,
  AdminHelpValidationError,
} from "@mundonettech/db";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { actionError, actionSuccess, closedFormObject, type ActionState } from "@/lib/action-state";
import { getDatabase } from "@/lib/db";
import { AdminAuthorizationError, getAdminSession } from "@/lib/security/admin-auth";
import { getRequestSecurityContext } from "@/lib/security/request-context";

const guideIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

const progressIntentSchema = z.enum(["progress", "complete", "dismiss", "reset"]);

function failure(error: unknown, mfaPrompt: string): ActionState {
  if (error instanceof AdminAuthorizationError && error.code === "MFA_STALE") {
    return {
      ...actionError(mfaPrompt),
      mfaStale: true,
    };
  }
  if (error instanceof AdminAuthorizationError) {
    return actionError("Tu sesión administrativa no está activa o no tiene permiso.");
  }
  if (error instanceof AdminHelpNotFoundError) {
    return actionError("El elemento de ayuda solicitado ya no existe.");
  }
  if (error instanceof AdminHelpForbiddenError) {
    return actionError("Este contenido de ayuda no está habilitado para tu rol actual.");
  }
  if (error instanceof AdminHelpValidationError || error instanceof z.ZodError) {
    return actionError(
      "Revisa los datos enviados: el comentario admite hasta 1.000 caracteres sin saltos o símbolos de control.",
    );
  }
  return actionError("No pudimos guardar el cambio en el Centro de ayuda. Inténtalo de nuevo.");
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
    return failure(error, "Confirma tu autenticador antes de marcar novedades como leídas.");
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
    return failure(error, "Confirma tu autenticador antes de marcar novedades como leídas.");
  }
}

export async function saveHelpProgressAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const session = await getAdminSession({
      permission: "dashboard:read",
      requireRecentMfa: true,
    });
    const fields = closedFormObject(formData, ["guideId", "currentStep", "intent"]);
    if (!fields) {
      return actionError("El formulario contiene campos inesperados o duplicados.");
    }
    const guideId = guideIdSchema.parse(fields.guideId ?? "");
    const rawStep = (fields.currentStep ?? "0").trim();
    if (!/^\d{1,3}$/.test(rawStep)) {
      return actionError("El número de paso no es válido.");
    }
    const currentStep = Number.parseInt(rawStep, 10);
    const intent = progressIntentSchema.parse(fields.intent ?? "progress");
    const context = await getRequestSecurityContext();
    await new AdminHelpService(getDatabase()).saveHelpProgress(
      { guideId, currentStep, intent },
      {
        actorAdminUserId: session.profile.id,
        ipHash: context.ipHash,
        userAgentHash: context.userAgentHash,
        requestId: randomUUID(),
      },
    );
    revalidatePath("/admin/ayuda");
    if (intent === "complete") {
      return actionSuccess("Guía marcada como completada en tu historial de capacitación.");
    }
    if (intent === "reset") {
      return actionSuccess("Recorrido reiniciado desde el paso 1.");
    }
    if (intent === "dismiss") {
      return actionSuccess("Preferencia guardada.");
    }
    return actionSuccess("Avance guardado en tu perfil.");
  } catch (error) {
    return failure(error, "Confirma tu autenticador antes de guardar tu avance de capacitación.");
  }
}

export async function submitHelpFeedbackAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const session = await getAdminSession({
      permission: "dashboard:read",
      requireRecentMfa: true,
    });
    const fields = closedFormObject(formData, ["guideId", "isHelpful", "comment"]);
    if (!fields) {
      return actionError("El formulario contiene campos inesperados o duplicados.");
    }
    const guideId = guideIdSchema.parse(fields.guideId ?? "");
    const isHelpfulRaw = fields.isHelpful ?? "";
    if (isHelpfulRaw !== "true" && isHelpfulRaw !== "false") {
      return actionError("Selecciona si la guía te resultó útil o si necesita mejorar.");
    }
    const isHelpful = isHelpfulRaw === "true";
    const comment = (fields.comment ?? "").trim() || null;
    const context = await getRequestSecurityContext();
    await new AdminHelpService(getDatabase()).submitHelpFeedback(
      { guideId, isHelpful, comment },
      {
        actorAdminUserId: session.profile.id,
        ipHash: context.ipHash,
        userAgentHash: context.userAgentHash,
        requestId: randomUUID(),
      },
    );
    revalidatePath("/admin/ayuda");
    return actionSuccess("Gracias: tu valoración quedó registrada.");
  } catch (error) {
    return failure(error, "Confirma tu autenticador antes de enviar tu valoración.");
  }
}
