"use server";

import { randomUUID } from "node:crypto";

import {
  consumeOperationRateLimit,
  IntegrationEnvironment,
  OperationRateLimitError,
} from "@mundonettech/db";
import {
  AveonlineShippingProvider,
  CredentialAlreadyExistsError,
  CredentialConflictError,
  CredentialForbiddenError,
  CredentialNotFoundError,
  CredentialRevokedError,
  parseAveonlineCredentials,
  parseWompiCredentials,
  PaymentProviderError,
  ShippingProviderError,
  WompiPaymentProvider,
} from "@mundonettech/integrations";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  actionError,
  actionSuccess,
  closedFormObject,
  formString,
  type ActionState,
} from "@/lib/action-state";
import { getDatabase } from "@/lib/db";
import { getIntegrationCredentialVault, getIntegrationEnvironment } from "@/lib/integrations";
import { AdminAuthorizationError, getAdminSession } from "@/lib/security/admin-auth";
import { getRequestSecurityContext } from "@/lib/security/request-context";

const accountNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[^\u0000-\u001f\u007f]+$/);
const secretSchema = z.string().trim().min(20).max(255);
const credentialSecretsSchema = z.object({
  publicKey: secretSchema,
  privateKey: secretSchema,
  integritySecret: secretSchema,
  eventsSecret: secretSchema,
});
const credentialInputSchema = credentialSecretsSchema.extend({ accountName: accountNameSchema });

type CredentialSecrets = z.infer<typeof credentialSecretsSchema>;

const secretFields = ["publicKey", "privateKey", "integritySecret", "eventsSecret"] as const;

async function authorize() {
  const session = await getAdminSession({
    permission: "integrations:write",
    requireRecentMfa: true,
  });
  const context = await getRequestSecurityContext();
  return {
    actorAdminUserId: session.profile.id,
    ipHash: context.ipHash,
    userAgentHash: context.userAgentHash ?? undefined,
    requestId: randomUUID(),
  };
}

function failure(error: unknown): ActionState {
  if (error instanceof AdminAuthorizationError && error.code === "MFA_STALE") {
    return {
      ...actionError("Confirma tu autenticador antes de modificar la bóveda."),
      mfaStale: true,
    };
  }
  if (error instanceof AdminAuthorizationError || error instanceof CredentialForbiddenError) {
    return actionError("Tu sesión no está autorizada para administrar integraciones.");
  }
  if (error instanceof CredentialAlreadyExistsError) {
    return actionError(
      "Ya existe una credencial activa con ese proveedor, ambiente y nombre de cuenta.",
    );
  }
  if (error instanceof CredentialConflictError) {
    return actionError("La credencial cambió en otra sesión. Recarga antes de reintentar.");
  }
  if (error instanceof CredentialNotFoundError || error instanceof CredentialRevokedError) {
    return actionError("La credencial ya no está activa en este ambiente.");
  }
  if (error instanceof PaymentProviderError) {
    return actionError(
      "Las llaves no tienen un formato Wompi válido o no corresponden a este ambiente.",
    );
  }
  return actionError(
    "No pudimos completar la operación de la bóveda. Revisa los datos e inténtalo de nuevo.",
  );
}

function secretValues(formData: FormData) {
  return {
    publicKey: formString(formData, "publicKey"),
    privateKey: formString(formData, "privateKey"),
    integritySecret: formString(formData, "integritySecret"),
    eventsSecret: formString(formData, "eventsSecret"),
  };
}

function plaintext(input: CredentialSecrets): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(
    new TextEncoder().encode(
      JSON.stringify({
        publicKey: input.publicKey,
        privateKey: input.privateKey,
        integritySecret: input.integritySecret,
        eventsSecret: input.eventsSecret,
      }),
    ),
  );
}

export async function createWompiCredentialAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let sealed: Uint8Array<ArrayBuffer> | undefined;
  try {
    const audit = await authorize();
    if (closedFormObject(formData, ["accountName", ...secretFields]) === null) {
      return actionError("El formulario contiene campos desconocidos o duplicados.");
    }
    const parsed = credentialInputSchema.safeParse({
      accountName: formString(formData, "accountName"),
      ...secretValues(formData),
    });
    if (!parsed.success) {
      return actionError("Completa la cuenta y las cuatro llaves Wompi sin espacios adicionales.");
    }
    const environment = getIntegrationEnvironment();
    sealed = plaintext(parsed.data);
    parseWompiCredentials(sealed, environment);
    await getIntegrationCredentialVault().create({
      provider: "wompi",
      accountName: parsed.data.accountName,
      plaintext: sealed,
      actorAdminUserId: audit.actorAdminUserId,
      audit: {
        requestId: audit.requestId,
        ipHash: audit.ipHash,
        userAgentHash: audit.userAgentHash,
      },
    });
    revalidatePath("/admin/integraciones");
    return actionSuccess(`Credencial cifrada y registrada en ${environment}.`);
  } catch (error) {
    return failure(error);
  } finally {
    sealed?.fill(0);
  }
}

export async function rotateWompiCredentialAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let sealed: Uint8Array<ArrayBuffer> | undefined;
  try {
    const audit = await authorize();
    if (closedFormObject(formData, ["credentialId", "accountName", ...secretFields]) === null) {
      return actionError("El formulario contiene campos desconocidos o duplicados.");
    }
    const id = z.string().uuid().safeParse(formString(formData, "credentialId"));
    const parsed = credentialSecretsSchema.safeParse(secretValues(formData));
    if (!id.success || !parsed.success) {
      return actionError("Completa todos los campos de rotación.");
    }
    const environment = getIntegrationEnvironment();
    sealed = plaintext(parsed.data);
    parseWompiCredentials(sealed, environment);
    await getIntegrationCredentialVault().rotate({
      credentialId: id.data,
      expectedProvider: "wompi",
      plaintext: sealed,
      actorAdminUserId: audit.actorAdminUserId,
      audit: {
        requestId: audit.requestId,
        ipHash: audit.ipHash,
        userAgentHash: audit.userAgentHash,
      },
    });
    revalidatePath("/admin/integraciones");
    return actionSuccess("Credencial rotada con un nonce nuevo.");
  } catch (error) {
    return failure(error);
  } finally {
    sealed?.fill(0);
  }
}

export async function reencryptCredentialAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const audit = await authorize();
    if (closedFormObject(formData, ["credentialId"]) === null) {
      return actionError("El formulario contiene campos desconocidos o duplicados.");
    }
    const id = z.string().uuid().safeParse(formString(formData, "credentialId"));
    if (!id.success) return actionError("La credencial seleccionada no es válida.");
    await getIntegrationCredentialVault().reencryptWithActiveKey(
      id.data,
      audit.actorAdminUserId,
      audit,
    );
    revalidatePath("/admin/integraciones");
    return actionSuccess("Credencial recifrada con la versión de clave activa.");
  } catch (error) {
    return failure(error);
  }
}

export async function revokeCredentialAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const audit = await authorize();
    if (closedFormObject(formData, ["credentialId", "confirmation"]) === null) {
      return actionError("El formulario contiene campos desconocidos o duplicados.");
    }
    const id = z.string().uuid().safeParse(formString(formData, "credentialId"));
    if (!id.success || formString(formData, "confirmation") !== "REVOCAR") {
      return actionError("Escribe REVOCAR para confirmar la revocación irreversible.");
    }
    const revoked = await getIntegrationCredentialVault().revoke(
      id.data,
      audit.actorAdminUserId,
      audit,
    );
    revalidatePath("/admin/integraciones");
    if (revoked.provider === "aveonline") revalidatePath("/admin/logistica");
    return actionSuccess(
      "Credencial revocada. Las nuevas operaciones en este ambiente ya no podrán usarla.",
    );
  } catch (error) {
    return failure(error);
  }
}

async function recordConnectionTestAudit(options: {
  actorAdminUserId: string;
  credentialId: string;
  provider: string;
  environment: IntegrationEnvironment;
  outcome: "OK" | "WARN" | "ERROR";
  requestId: string;
  ipHash: Uint8Array<ArrayBuffer>;
  userAgentHash?: Uint8Array<ArrayBuffer> | undefined;
}): Promise<void> {
  await getDatabase()
    .adminActionLog.create({
      data: {
        actorAdminUserId: options.actorAdminUserId,
        action: "INTEGRATION_CONNECTION_TESTED",
        targetType: "IntegrationCredential",
        targetId: options.credentialId,
        requestId: options.requestId,
        ipHash: options.ipHash,
        userAgentHash: options.userAgentHash ?? null,
        metadata: {
          provider: options.provider,
          environment: options.environment,
          outcome: options.outcome,
        },
      },
    })
    .catch(() => undefined);
}

export async function testIntegrationCredentialAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let revealed: Uint8Array | undefined;
  try {
    const session = await getAdminSession({
      permission: "integrations:read",
      requireRecentMfa: true,
    });
    const context = await getRequestSecurityContext();
    const requestId = randomUUID();
    const db = getDatabase();
    await consumeOperationRateLimit(db, {
      operation: "admin.integrations.connection.test",
      subject: { type: "IP" },
      ipHash: context.ipHash,
      limit: 20,
      windowSeconds: 60,
    });
    if (closedFormObject(formData, ["credentialId"]) === null) {
      return actionError("El formulario contiene campos desconocidos o duplicados.");
    }
    const parsedId = z.string().uuid().safeParse(formString(formData, "credentialId"));
    if (!parsedId.success) return actionError("La credencial seleccionada no es válida.");
    const environment = getIntegrationEnvironment();
    const record = await db.integrationCredential.findUnique({
      where: { id: parsedId.data },
      select: { id: true, provider: true, environment: true, revokedAt: true },
    });
    if (!record || record.environment !== environment || record.revokedAt) {
      return actionError("La credencial ya no está activa en este ambiente.");
    }
    if (record.provider !== "wompi" && record.provider !== "aveonline") {
      return actionError(
        "La prueba de conexión de solo lectura está disponible para Wompi y Aveonline.",
      );
    }
    const vault = getIntegrationCredentialVault(db);
    revealed = await vault.forSystemProvider(record.provider).reveal(record.id);
    if (record.provider === "wompi") {
      const credentials = parseWompiCredentials(revealed, environment);
      const probe = await new WompiPaymentProvider(credentials, {
        timeoutMs: 8_000,
      }).verifyConnection();
      await recordConnectionTestAudit({
        actorAdminUserId: session.profile.id,
        credentialId: record.id,
        provider: record.provider,
        environment,
        outcome: "OK",
        requestId,
        ipHash: context.ipHash,
        userAgentHash: context.userAgentHash ?? undefined,
      });
      const modeLabel = probe.mode === "prod" ? "Producción" : "Sandbox";
      const merchantSegment = probe.merchantName ? ` · comercio ${probe.merchantName}` : "";
      return actionSuccess(
        `Conexión Wompi (${modeLabel}) verificada en ${probe.latencyMs} ms${merchantSegment}. Llave pública y llave privada aceptadas sin crear transacciones.`,
      );
    }
    const credentials = parseAveonlineCredentials(revealed, environment);
    const probe = await new AveonlineShippingProvider(credentials, {
      allowLoopback: environment === IntegrationEnvironment.LOCAL,
      timeoutMs: 10_000,
    }).verifyConnection();
    const warnings: string[] = [];
    if (environment === IntegrationEnvironment.PRD && probe.isDemoAccount) {
      warnings.push(
        "La cuenta autenticada corresponde al demo público (15289) y no debe usarse en producción.",
      );
    }
    if (!probe.companyIdMatches) {
      warnings.push(
        `El ID de empresa configurado no coincide con el autenticado por Aveonline (${probe.companyId}).`,
      );
    }
    if (!probe.agentMatched) {
      const suggestion = probe.resolvedAgentId
        ? ` Agente disponible en la cuenta: #${probe.resolvedAgentId}${probe.resolvedAgentName ? ` (${probe.resolvedAgentName})` : ""}.`
        : "";
      warnings.push(
        `El ID de agente configurado no figura entre los ${probe.agentCount} agentes activos de la cuenta.${suggestion}`,
      );
    }
    if (!probe.carrierMatched) {
      warnings.push(
        `El ID de transportador configurado no figura entre las ${probe.carrierCount} transportadoras habilitadas.`,
      );
    }
    if (warnings.length > 0) {
      await recordConnectionTestAudit({
        actorAdminUserId: session.profile.id,
        credentialId: record.id,
        provider: record.provider,
        environment,
        outcome: "WARN",
        requestId,
        ipHash: context.ipHash,
        userAgentHash: context.userAgentHash ?? undefined,
      });
      return actionError(
        `Aveonline autenticó (${probe.latencyMs} ms), pero detectamos ajustes pendientes: ${warnings.join(" ")}`,
      );
    }
    await recordConnectionTestAudit({
      actorAdminUserId: session.profile.id,
      credentialId: record.id,
      provider: record.provider,
      environment,
      outcome: "OK",
      requestId,
      ipHash: context.ipHash,
      userAgentHash: context.userAgentHash ?? undefined,
    });
    const modeNote = probe.isDemoAccount ? "cuenta demo de pruebas" : "cuenta comercial";
    const agentSegment = probe.resolvedAgentId
      ? ` · agente #${probe.resolvedAgentId}${probe.resolvedAgentCity ? ` (${probe.resolvedAgentCity})` : ""}`
      : "";
    const carrierSegment = probe.carrierName ? ` · transportadora ${probe.carrierName}` : "";
    return actionSuccess(
      `Conexión Aveonline verificada en ${probe.latencyMs} ms (${modeNote} #${probe.companyId}${agentSegment}${carrierSegment}, ${probe.agentCount} agentes y ${probe.carrierCount} transportadoras activas). No se generó ninguna guía.`,
    );
  } catch (error) {
    if (error instanceof OperationRateLimitError) {
      return actionError(
        `Has realizado demasiadas pruebas de conexión. Inténtalo de nuevo en ${error.retryAfterSeconds} segundos.`,
      );
    }
    if (error instanceof PaymentProviderError) {
      if (error.code === "HTTP_ERROR") {
        return actionError(
          "Wompi rechazó las llaves configuradas para este ambiente. Verifica la llave pública y la llave privada.",
        );
      }
      return actionError(
        "No pudimos confirmar respuesta de Wompi en este momento. Inténtalo de nuevo en unos segundos.",
      );
    }
    if (error instanceof ShippingProviderError) {
      if (error.code === "HTTP_ERROR") {
        return actionError(
          "Aveonline rechazó el usuario o la contraseña configurados. Revisa las credenciales antes de despachar.",
        );
      }
      return actionError(
        "No pudimos validar respuesta de Aveonline en este momento. Verifica la URL de autenticación e inténtalo de nuevo.",
      );
    }
    return failure(error);
  } finally {
    revealed?.fill(0);
  }
}
