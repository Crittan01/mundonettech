"use server";

import { randomUUID } from "node:crypto";

import {
  InvoiceConflictError,
  InvoiceNotFoundError,
  InvoiceProviderError,
  InvoiceValidationError,
} from "@mundonettech/integrations";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  actionError,
  actionSuccess,
  formEntries,
  formString,
  type ActionState,
} from "@/lib/action-state";
import { invoiceService } from "@/lib/integrations";
import { AdminAuthorizationError, getAdminSession } from "@/lib/security/admin-auth";
import { getRequestSecurityContext } from "@/lib/security/request-context";

function safeSnapshot(): Record<string, string> {
  return {};
}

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

async function authorize(formData: FormData, allowedFields: readonly string[]) {
  const session = await getAdminSession({ permission: "invoices:write", requireRecentMfa: true });
  assertClosedForm(formData, allowedFields);
  const security = await getRequestSecurityContext();
  return {
    actorAdminUserId: session.profile.id,
    ipHash: security.ipHash,
    userAgentHash: security.userAgentHash,
    requestId: randomUUID(),
  };
}

function failure(error: unknown, values: Record<string, string>): ActionState {
  if (error instanceof AdminAuthorizationError && error.code === "MFA_STALE")
    return {
      ...actionError("Confirma tu autenticador antes de operar documentos fiscales.", values),
      mfaStale: true,
    };
  if (error instanceof AdminAuthorizationError)
    return actionError("Tu sesión no está autorizada para operar facturación.", values);
  if (error instanceof InvoiceConflictError)
    return actionError(
      error.code === "NOT_READY"
        ? "La orden, factura o resolución aún no está lista. Revisa su estado y configuración."
        : "El documento cambió o tiene una transmisión en curso. Recarga antes de continuar.",
      values,
    );
  if (error instanceof InvoiceProviderError)
    return actionError(
      error.code === "NETWORK_UNCERTAIN"
        ? "El resultado DIAN es incierto; la próxima operación consultará el documento antes de retransmitir."
        : "El proveedor DIAN no aceptó el documento o la respuesta no es válida.",
      values,
    );
  if (error instanceof InvoiceNotFoundError)
    return actionError("El documento fiscal ya no está disponible.", values);
  if (
    error instanceof InvoiceValidationError ||
    error instanceof z.ZodError ||
    error instanceof TypeError
  )
    return actionError(
      "La orden o el documento no cumple los snapshots fiscales obligatorios.",
      values,
    );
  return actionError(
    "No pudimos completar la operación fiscal. Revisa el estado e inténtalo de nuevo.",
    values,
  );
}

function revalidateFiscalViews() {
  revalidatePath("/admin", "layout");
  revalidatePath("/admin/facturacion");
  revalidatePath("/admin/hoy");
  revalidatePath("/admin/finanzas");
  revalidatePath("/admin/pedidos");
}

export async function prepareInvoiceAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = safeSnapshot();
  try {
    const audit = await authorize(formData, ["orderId"]);
    const result = await invoiceService().prepareInvoice(
      z.string().uuid().parse(formString(formData, "orderId")),
      undefined,
      audit,
    );
    revalidateFiscalViews();
    return actionSuccess(`Factura ${result.fullNumber} preparada con CUFE sellado.`);
  } catch (error) {
    return failure(error, values);
  }
}

export async function transmitInvoiceAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = safeSnapshot();
  let authorized = false;
  try {
    const audit = await authorize(formData, ["invoiceId"]);
    authorized = true;
    const result = await invoiceService().transmitInvoice(
      z.string().uuid().parse(formString(formData, "invoiceId")),
      `admin:${audit.actorAdminUserId}`,
      audit,
    );
    revalidateFiscalViews();
    if (result.status !== "ACCEPTED") {
      return actionError(
        result.status === "UNCERTAIN"
          ? `Factura ${result.fullNumber} con resultado incierto. Concilia antes de retransmitir.`
          : `Factura ${result.fullNumber} rechazada por el proveedor fiscal.`,
        values,
      );
    }
    return actionSuccess(`Factura ${result.fullNumber}: aceptada.`);
  } catch (error) {
    if (authorized) revalidateFiscalViews();
    return failure(error, values);
  }
}

export async function prepareCreditNoteAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = safeSnapshot();
  try {
    const audit = await authorize(formData, ["refundId"]);
    const result = await invoiceService().prepareCreditNote(
      z.string().uuid().parse(formString(formData, "refundId")),
      audit,
    );
    revalidateFiscalViews();
    return actionSuccess(`Nota crédito ${result.fullNumber} preparada con CUDE sellado.`);
  } catch (error) {
    return failure(error, values);
  }
}

export async function transmitCreditNoteAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = safeSnapshot();
  let authorized = false;
  try {
    const audit = await authorize(formData, ["creditNoteId"]);
    authorized = true;
    const result = await invoiceService().transmitCreditNote(
      z.string().uuid().parse(formString(formData, "creditNoteId")),
      `admin:${audit.actorAdminUserId}`,
      audit,
    );
    revalidateFiscalViews();
    if (result.status !== "ACCEPTED") {
      return actionError(
        result.status === "UNCERTAIN"
          ? `Nota crédito ${result.fullNumber} con resultado incierto. Concilia antes de retransmitir.`
          : `Nota crédito ${result.fullNumber} rechazada por el proveedor fiscal.`,
        values,
      );
    }
    return actionSuccess(`Nota crédito ${result.fullNumber}: aceptada.`);
  } catch (error) {
    if (authorized) revalidateFiscalViews();
    return failure(error, values);
  }
}
