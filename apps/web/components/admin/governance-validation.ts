export interface AuditFilterValues {
  readonly actor: string;
  readonly action: string;
  readonly targetType: string;
  readonly selfDealing: string;
  readonly from: string;
  readonly to: string;
}

export interface UserFilterValues {
  readonly q: string;
  readonly role: string;
  readonly status: string;
}

export interface SecurityEventFilterValues {
  readonly eventType: string;
  readonly from: string;
  readonly to: string;
}

export type FilterErrors<T> = Partial<Record<keyof T, string>>;

export function isValidCalendarDate(value: string): boolean {
  const match = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    !Number.isNaN(probe.getTime()) &&
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

export function bogotaFilterDate(value: string, endOfDay = false): Date | undefined {
  if (!isValidCalendarDate(value)) return undefined;
  const date = new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}-05:00`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function validateDateRange<T extends { readonly from: string; readonly to: string }>(
  values: T,
  errors: FilterErrors<T>,
): void {
  if (values.from && !isValidCalendarDate(values.from)) {
    errors.from = "Ingresa una fecha inicial válida en formato AAAA-MM-DD.";
  }
  if (values.to && !isValidCalendarDate(values.to)) {
    errors.to = "Ingresa una fecha final válida en formato AAAA-MM-DD.";
  }
  if (!errors.from && !errors.to && values.from && values.to && values.from > values.to) {
    errors.to = "La fecha inicial no puede ser posterior a la final.";
  }
}

export function hasFilterErrors(errors: object): boolean {
  return Object.values(errors).some((message) => typeof message === "string" && message.length > 0);
}

export const auditActionLabels: Readonly<Record<string, string>> = {
  ADMIN_USER_INVITED: "Invitación de administrador",
  ADMIN_USER_UPDATED: "Actualización de administrador",
  ADMIN_INVITATION_ACCEPTED: "Invitación administrativa activada",
  ADMIN_MFA_VERIFIED: "Segundo factor TOTP verificado",
  ADMIN_STEP_UP_VERIFIED: "Confirmación reciente de MFA",
  ADMIN_RECOVERY_CODE_USED: "Uso de código de recuperación",
  ADMIN_RECOVERY_CODES_REGENERATED: "Regeneración de códigos de recuperación",
  ADMIN_SESSIONS_REVOKED_ALL: "Cierre global de sesiones administrativas",
  INTEGRATION_CREDENTIAL_CREATED: "Credencial creada en bóveda",
  INTEGRATION_CREDENTIAL_ROTATED: "Credencial rotada en bóveda",
  INTEGRATION_CREDENTIAL_REENCRYPTED: "Credencial recifrada en bóveda",
  INTEGRATION_CREDENTIAL_REVOKED: "Credencial revocada en bóveda",
  META_CATALOG_FEED_REFRESHED: "Actualización del feed de catálogo Meta",
  META_CAPI_RETRY_RECONCILED: "Reintento Meta CAPI conciliado",
  META_CAPI_UNCERTAIN_CONFIRMED: "Recepción Meta CAPI confirmada",
  META_CAPI_EVENT_DISCARDED: "Evento Meta CAPI descartado",
  CHANNEL_OAUTH_STARTED: "Inicio de autorización OAuth de canal",
  CHANNEL_ACCOUNT_DISCONNECTED: "Desvinculación de cuenta de canal",
  STORE_SETTINGS_UPDATED: "Actualización de configuración de tienda",
  TAX_INVOICE_ACCEPTED: "Factura electrónica aceptada",
  CREDIT_NOTE_ACCEPTED: "Nota crédito aceptada",
  ORDER_REFUND_COMPLETED: "Reembolso completado",
  FINANCE_CSV_EXPORTED: "Exportación de reporte financiero",
};

export const auditTargetTypeLabels: Readonly<Record<string, string>> = {
  AdminUser: "Usuario administrativo",
  AdminRecoveryCode: "Códigos de recuperación",
  IntegrationCredential: "Credencial de integración",
  MetaCapiEvent: "Evento Meta CAPI",
  MetaCatalogFeed: "Feed de catálogo Meta",
  ChannelAccount: "Cuenta de canal de venta",
  ChannelOAuthAttempt: "Autorización OAuth de canal",
  StoreSettings: "Configuración de tienda",
  TaxInvoice: "Factura electrónica",
  CreditNote: "Nota crédito",
  OrderRefund: "Reembolso",
  PaymentAttempt: "Intento de pago",
  PaymentTransaction: "Transacción de pago",
  Shipment: "Envío",
  Product: "Producto",
  CmsPage: "Página CMS",
  CmsMedia: "Recurso multimedia",
  UrlRedirect: "Redirección URL",
  FinanceReport: "Reporte financiero",
};

export function validateAuditFilters(values: AuditFilterValues): FilterErrors<AuditFilterValues> {
  const actor = values.actor.trim();
  const action = values.action.trim();
  const targetType = values.targetType.trim();
  const errors: FilterErrors<AuditFilterValues> = {};
  if (actor.length > 100) {
    errors.actor = "La búsqueda por actor admite máximo 100 caracteres.";
  }
  if (action && !/^[A-Z0-9_]{1,100}$/.test(action)) {
    errors.action = "Usa mayúsculas, números y guion bajo; por ejemplo, ADMIN_USER_UPDATED.";
  }
  if (targetType && !/^[A-Za-z0-9_]{1,100}$/.test(targetType)) {
    errors.targetType = "Usa letras, números y guion bajo; por ejemplo, AdminUser.";
  }
  if (!["", "true", "false"].includes(values.selfDealing)) {
    errors.selfDealing = "Selecciona una opción válida de autogestión.";
  }
  validateDateRange(values, errors);
  return errors;
}

export function validateUserFilters(
  values: UserFilterValues,
  allowedRoles: readonly string[],
): FilterErrors<UserFilterValues> {
  const q = values.q.trim();
  const errors: FilterErrors<UserFilterValues> = {};
  if (q.length > 100) {
    errors.q = "La búsqueda admite máximo 100 caracteres.";
  }
  if (values.role && !allowedRoles.includes(values.role)) {
    errors.role = "Selecciona un rol válido.";
  }
  if (values.status && !["INVITED", "ACTIVE", "SUSPENDED"].includes(values.status)) {
    errors.status = "Selecciona un estado válido.";
  }
  return errors;
}

export function validateSecurityEventFilters(
  values: SecurityEventFilterValues,
  allowedEventTypes: readonly string[],
): FilterErrors<SecurityEventFilterValues> {
  const errors: FilterErrors<SecurityEventFilterValues> = {};
  if (values.eventType && !allowedEventTypes.includes(values.eventType)) {
    errors.eventType = "Selecciona un tipo de evento válido.";
  }
  validateDateRange(values, errors);
  return errors;
}
