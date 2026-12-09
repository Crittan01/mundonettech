export const statusLabels: Record<string, string> = {
  ACTIVE: "Activa",
  REAUTH_REQUIRED: "Requiere autorización",
  DISCONNECTED: "Desvinculada",
  DRAFT: "Borrador",
  PAUSED: "Pausada",
  RECONCILE_REQUIRED: "Requiere conciliación",
  CLOSED: "Cerrada",
};

export const jobStatusLabels: Record<string, string> = {
  PENDING: "Pendiente",
  PROCESSING: "En proceso",
  RETRY_SCHEDULED: "Reintento programado",
  SUCCEEDED: "Completado",
  FAILED: "Fallido",
  UNCERTAIN: "Incierto",
  SUPERSEDED: "Reemplazado",
};

export const jobKindLabels: Record<string, string> = {
  PUBLISH: "Publicación",
  SYNC_CONTENT: "Contenido/estado",
  SYNC_PRICE: "Precio",
  SYNC_LOCAL_STOCK: "Inventario",
  RECONCILE_REMOTE: "Conciliación",
};

const providerErrorLabels: Readonly<Record<string, string>> = {
  FULL_STOCK_DIVERGENCE:
    "Mercado Libre Full reporta una cantidad distinta a la instantánea local. Full solo se concilia por lectura; no se escribe desde la tienda.",
  REMOTE_DIVERGENCE:
    "El precio, inventario o identidad remota difiere de la instantánea esperada. Revisa el vendedor antes de reintentar.",
  REMOTE_STATUS_DIVERGENCE:
    "El estado remoto en Mercado Libre difiere del esperado o está en revisión del proveedor. Revisa tu cuenta de vendedor antes de reintentar.",
  PROVIDER_UNCERTAIN:
    "Mercado Libre no confirmó un resultado duradero. Concilia por SKU antes de cualquier reintento.",
  PROVIDER_REJECTED:
    "Mercado Libre rechazó los datos enviados. Revisa la configuración del vendedor y la categoría antes de reintentar.",
  INVALID_RESPONSE:
    "Mercado Libre devolvió una respuesta inválida o incompleta. Concilia el estado remoto antes de reintentar.",
  PERSISTENCE_CONFLICT:
    "Hubo un conflicto al guardar la respuesta remota. Concilia el estado antes de reintentar.",
  SYNC_UNCERTAIN:
    "La sincronización terminó sin confirmación duradera. Concilia el estado remoto antes de cualquier escritura.",
  CLAIM_EXPIRED:
    "El reclamo del trabajo expiró antes de confirmar el resultado. Concilia el estado remoto antes de reintentar.",
  VERSION_CONFLICT:
    "El inventario cambió durante la escritura. El proceso en segundo plano releerá x-version antes de reintentar.",
  ACCOUNT_DISCONNECTED:
    "La cuenta fue desvinculada; reconectarla no reactiva publicaciones automáticamente.",
  UNAUTHORIZED: "Mercado Libre rechazó el token. Reconecta la cuenta antes de continuar.",
  CHANNEL_API_UNAUTHORIZED:
    "Mercado Libre rechazó el token durante una consulta o sincronización. Reconecta la cuenta antes de continuar.",
  REMOTE_REVOCATION_UNCERTAIN:
    "Acceso local revocado; Mercado Libre no confirmó la revocación remota. Revisa los permisos en la cuenta de vendedor.",
  REFRESH_GRANT_INVALID:
    "Mercado Libre invalidó la autorización. Reconecta la cuenta con el vendedor correcto.",
  REFRESH_CLIENT_REJECTED:
    "Mercado Libre rechazó las credenciales de la aplicación al renovar el token. Reconecta la cuenta.",
  REFRESH_ACCESS_DENIED:
    "Mercado Libre denegó el acceso durante la renovación del token. Reconecta la cuenta con el vendedor principal.",
  REFRESH_INVALID_RESPONSE:
    "Mercado Libre devolvió una respuesta inválida al renovar el token. Reconecta la cuenta de forma segura.",
  REFRESH_REJECTED:
    "Mercado Libre rechazó la renovación del token. Reconecta la cuenta antes de continuar.",
  REFRESH_CONFLICT:
    "La cuenta o su credencial cambiaron durante la renovación. Revisa el estado y reconecta si es necesario.",
  REFRESH_FORBIDDEN:
    "La cuenta administradora ya no está autorizada para renovar el token. Reconecta con un usuario autorizado.",
  REFRESH_UNCERTAIN:
    "Una renovación anterior terminó sin confirmación duradera. Reconecta la cuenta antes de sincronizar.",
  INVALID_INPUT: "Los datos de la publicación no cumplen el contrato esperado por Mercado Libre.",
  NOT_FOUND: "El recurso asociado ya no existe en Mercado Libre o en el catálogo local.",
  FORBIDDEN: "La cuenta no tiene permisos suficientes para completar esta operación.",
  CONFLICT:
    "El estado cambió en otra operación concurrente. Recarga y concilia antes de continuar.",
  REAUTH_REQUIRED: "Reconecta la cuenta de Mercado Libre antes de sincronizar.",
  RECONCILE_REQUIRED:
    "Primero concilia el estado remoto de la publicación; no se creará un duplicado.",
  SUPERSEDED: "El trabajo fue reemplazado por una solicitud más reciente.",
};

export const oauthMessages: Record<string, { message: string; error: boolean }> = {
  connected: {
    message: "Cuenta de Mercado Libre conectada y tokens cifrados correctamente.",
    error: false,
  },
  denied: {
    message: "Mercado Libre no autorizó la conexión. Puedes iniciar una nueva autorización.",
    error: true,
  },
  forbidden: {
    message:
      "La cuenta administradora que inició la autorización ya no tiene permisos activos en este ambiente.",
    error: true,
  },
  expired: {
    message: "La autorización expiró. Inicia una nueva conexión con MFA reciente.",
    error: true,
  },
  replay: {
    message: "El estado OAuth es inválido o ya fue utilizado. Inicia una nueva conexión.",
    error: true,
  },
  conflict: {
    message:
      "La cuenta cambió durante la conexión. Revisa la cuenta existente antes de reintentar.",
    error: true,
  },
  uncertain: {
    message:
      "No pudimos confirmar el resultado. No se reutilizó el código; inicia una nueva autorización.",
    error: true,
  },
};

const jobFailureShortLabels: Readonly<Record<string, string>> = {
  FULL_STOCK_DIVERGENCE: "Divergencia de inventario en Mercado Libre Full",
  REMOTE_DIVERGENCE: "Divergencia frente al estado remoto",
  REMOTE_STATUS_DIVERGENCE: "Divergencia de estado remoto",
  PROVIDER_UNCERTAIN: "Resultado incierto del proveedor",
  PROVIDER_REJECTED: "Datos rechazados por Mercado Libre",
  INVALID_RESPONSE: "Respuesta inválida de Mercado Libre",
  PERSISTENCE_CONFLICT: "Conflicto al persistir el resultado remoto",
  SYNC_UNCERTAIN: "Sincronización sin confirmación duradera",
  CLAIM_EXPIRED: "Reclamo de trabajo expirado",
  VERSION_CONFLICT: "Conflicto de versión de inventario remoto",
  ACCOUNT_DISCONNECTED: "Cuenta desvinculada",
  UNAUTHORIZED: "Token rechazado por Mercado Libre",
  CHANNEL_API_UNAUTHORIZED: "Token rechazado por la API de Mercado Libre",
  REMOTE_REVOCATION_UNCERTAIN: "Revocación remota sin confirmar",
  REFRESH_GRANT_INVALID: "Autorización invalidada",
  REFRESH_CLIENT_REJECTED: "Aplicación rechazada al renovar token",
  REFRESH_ACCESS_DENIED: "Acceso denegado al renovar token",
  REFRESH_INVALID_RESPONSE: "Respuesta inválida al renovar token",
  REFRESH_REJECTED: "Renovación de token rechazada",
  REFRESH_CONFLICT: "Conflicto concurrente al renovar token",
  REFRESH_FORBIDDEN: "Operador sin permisos para renovar token",
  REFRESH_UNCERTAIN: "Renovación anterior sin confirmación",
  INVALID_INPUT: "Datos inválidos para la sincronización",
  NOT_FOUND: "Recurso no encontrado",
  FORBIDDEN: "Operación no autorizada",
  CONFLICT: "Conflicto de estado concurrente",
  REAUTH_REQUIRED: "Requiere reconectar la cuenta",
  RECONCILE_REQUIRED: "Requiere conciliación remota previa",
  SUPERSEDED: "Reemplazado por un trabajo más reciente",
};

export const allowedListingStatuses = [
  "DRAFT",
  "ACTIVE",
  "PAUSED",
  "RECONCILE_REQUIRED",
  "CLOSED",
] as const;

export function maskedSeller(value: string): string {
  if (value.length < 5) return "••••";
  return `${value.slice(0, 2)}••••${value.slice(-2)}`;
}

export function providerErrorMessage(code: string): string {
  return Object.hasOwn(providerErrorLabels, code)
    ? providerErrorLabels[code]!
    : "La última operación no terminó correctamente. Revisa el trabajo y concilia antes de reintentar.";
}

export function formatJobFailureCode(code: string): string {
  return Object.hasOwn(jobFailureShortLabels, code)
    ? jobFailureShortLabels[code]!
    : "Fallo operativo registrado";
}

export interface SerializedChannelAccount {
  readonly id: string;
  readonly label: string;
  readonly status: string;
  readonly environment: string;
  readonly externalAccountId: string;
  readonly scopes: readonly string[];
  readonly tokenExpiresAtLabel: string;
  readonly lastRefreshedAtLabel: string;
  readonly lastRefreshError: string | null;
}

export interface SerializedChannelSyncJob {
  readonly id: string;
  readonly listingId: string;
  readonly kind: string;
  readonly status: string;
  readonly attempts: number;
  readonly failureCode: string | null;
  readonly createdAtLabel: string;
}
