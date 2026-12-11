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
  // Gobierno, acceso y seguridad administrativa
  ADMIN_BOOTSTRAPPED: "Alta inicial de superadministrador",
  ADMIN_USER_INVITED: "Invitación de administrador",
  ADMIN_USER_UPDATED: "Actualización de administrador",
  ADMIN_INVITATION_ACCEPTED: "Invitación administrativa activada",
  ADMIN_MFA_VERIFIED: "Segundo factor TOTP verificado",
  ADMIN_STEP_UP_VERIFIED: "Confirmación reciente de MFA",
  ADMIN_RECOVERY_CODE_USED: "Uso de código de recuperación",
  ADMIN_RECOVERY_CODES_REGENERATED: "Regeneración de códigos de recuperación",
  ADMIN_SESSIONS_REVOKED_ALL: "Cierre global de sesiones administrativas",

  // Ayuda operativa y notificaciones
  HELP_GUIDE_COMPLETED: "Guía operativa completada",
  HELP_ONBOARDING_DISMISSED: "Guía de bienvenida descartada",
  HELP_PROGRESS_UPDATED: "Avance de guía operativa guardado",
  HELP_FEEDBACK_SUBMITTED: "Comentario de ayuda enviado",
  NOTIFICATION_MARKED_READ: "Notificación marcada como leída",
  NOTIFICATIONS_MARKED_ALL_READ: "Todas las notificaciones marcadas como leídas",
  RELEASE_NOTE_MARKED_READ: "Novedad marcada como leída",
  RELEASE_NOTES_MARKED_ALL_READ: "Todas las novedades marcadas como leídas",

  // Bóveda de credenciales, Meta y configuración
  INTEGRATION_CREDENTIAL_CREATED: "Credencial creada en bóveda",
  INTEGRATION_CREDENTIAL_ROTATED: "Credencial rotada en bóveda",
  INTEGRATION_CREDENTIAL_REENCRYPTED: "Credencial recifrada en bóveda",
  INTEGRATION_CREDENTIAL_REVOKED: "Credencial revocada en bóveda",
  INTEGRATION_CONNECTION_TESTED: "Prueba de conexión de integración",
  META_CATALOG_FEED_REFRESHED: "Actualización del catálogo Meta",
  META_CAPI_RETRY_RECONCILED: "Reintento Meta CAPI conciliado",
  META_CAPI_UNCERTAIN_CONFIRMED: "Recepción Meta CAPI confirmada",
  META_CAPI_EVENT_DISCARDED: "Evento Meta CAPI descartado",
  STORE_SETTINGS_UPDATED: "Actualización de configuración de tienda",
  STORE_SETTINGS_COD_TOGGLED: "Estado de pago contraentrega actualizado",

  // Catálogo, taxonomía, inventario y medios
  CATALOG_PRODUCT_CREATED: "Producto creado",
  CATALOG_PRODUCT_UPDATED: "Producto actualizado",
  CATALOG_VARIANT_CREATED: "Variante creada",
  CATALOG_VARIANT_UPDATED: "Variante actualizada",
  CATALOG_STOCK_ADJUSTED: "Ajuste de inventario",
  CATALOG_ATTRIBUTE_UPSERTED: "Atributo de producto guardado",
  CATALOG_ATTRIBUTE_REMOVED: "Atributo de producto eliminado",
  CATALOG_COMPATIBILITY_UPSERTED: "Compatibilidad de producto guardada",
  CATALOG_COMPATIBILITY_REMOVED: "Compatibilidad de producto eliminada",
  CATALOG_MEDIA_CREATED: "Medio de producto cargado",
  CATALOG_MEDIA_UPDATED: "Medio de producto actualizado",
  CATALOG_MEDIA_ARCHIVED: "Medio de producto archivado",
  CATEGORY_CREATED: "Categoría creada",
  CATEGORY_UPDATED: "Categoría actualizada",
  CATEGORY_ARCHIVED: "Categoría archivada",
  BRAND_CREATED: "Marca creada",
  BRAND_UPDATED: "Marca actualizada",
  BRAND_ARCHIVED: "Marca archivada",

  // Precios, cupones, paquetes y escalas mayoristas
  COUPON_CREATED: "Cupón creado",
  COUPON_UPDATED: "Cupón actualizado",
  COUPON_ARCHIVED: "Cupón archivado",
  BUNDLE_CREATED: "Paquete promocional creado",
  BUNDLE_UPDATED: "Paquete promocional actualizado",
  BUNDLE_ARCHIVED: "Paquete promocional archivado",
  WHOLESALE_TIER_CREATED: "Escala mayorista creada",
  WHOLESALE_TIER_UPDATED: "Escala mayorista actualizada",
  WHOLESALE_TIER_ARCHIVED: "Escala mayorista archivada",

  // Carrito y venta asistida
  ASSISTED_CART_CREATED: "Carrito de venta asistida creado",
  ASSISTED_CART_CANCELLED: "Carrito de venta asistida cancelado",
  ASSISTED_PAYMENT_LINK_ISSUED: "Enlace de pago asistido emitido",
  CART_VARIANT_ADDED: "Variante agregada al carrito",
  CART_VARIANT_QUANTITY_UPDATED: "Cantidad de variante actualizada en carrito",
  CART_BUNDLE_ADDED: "Paquete agregado al carrito",
  CART_BUNDLE_QUANTITY_UPDATED: "Cantidad de paquete actualizada en carrito",
  CART_ITEM_REMOVED: "Ítem eliminado del carrito",
  CART_CLEARED: "Carrito vaciado",
  CART_COUPON_APPLIED: "Cupón aplicado al carrito",
  CART_COUPON_REMOVED: "Cupón retirado del carrito",

  // Pagos, saldo a favor, reembolsos y bloqueos
  BANK_TRANSFER_CONFIRMED: "Transferencia bancaria confirmada",
  COD_REMITTANCE_RECONCILED: "Remesa contraentrega conciliada",
  PAYMENT_ATTEMPT_CANCELLED: "Intento de pago cancelado",
  PAYMENT_IDENTITY_BLOCKED: "Identidad bloqueada en pagos",
  PAYMENT_IDENTITY_UNBLOCKED: "Identidad desbloqueada en pagos",
  PAYMENT_REFUND_RECONCILED: "Reembolso conciliado con pasarela",
  PAYMENT_VOID_REQUESTED: "Anulación de pago solicitada",
  PAYMENT_VOID_RESULT_RECORDED: "Resultado de anulación registrado",
  PAYMENT_VOID_RECONCILED: "Anulación de pago conciliada",
  STORE_CREDIT_GRANT: "Saldo a favor abonado",
  STORE_CREDIT_WITHDRAWAL: "Saldo a favor debitado",
  STORE_CREDIT_ACTIVATED: "Cuenta de saldo a favor activada",
  STORE_CREDIT_DEACTIVATED: "Cuenta de saldo a favor desactivada",
  ORDER_REFUND_REQUESTED: "Reembolso solicitado",
  ORDER_REFUND_APPROVED: "Reembolso aprobado",
  ORDER_REFUND_REJECTED: "Reembolso rechazado",
  ORDER_REFUND_CANCELLED: "Reembolso cancelado",
  ORDER_REFUND_EXECUTION_STARTED: "Ejecución de reembolso iniciada",
  ORDER_REFUND_COMPLETED: "Reembolso completado",

  // Logística, envíos y zonas de entrega propia
  ORDER_FULFILLMENT_CREATED: "Orden de alistamiento creada",
  FULFILLMENT_PICKING_STARTED: "Alistamiento iniciado",
  FULFILLMENT_PACKED: "Bultos empacados y sellados",
  SHIPMENT_LABEL_CLAIMED: "Solicitud de guía reclamada",
  SHIPMENT_LABEL_GENERATED: "Guía de envío generada",
  SHIPMENT_LABEL_REJECTED: "Guía de envío rechazada",
  SHIPMENT_LABEL_MARKED_UNCERTAIN: "Guía marcada en estado incierto",
  SHIPMENT_LABEL_RECONCILIATION_STARTED: "Conciliación de guía iniciada",
  SHIPMENT_LABEL_RECONCILED_NOT_FOUND: "Guía conciliada como inexistente",
  SHIPMENT_SERIALS_ASSIGNED: "Seriales asignados al envío",
  SHIPMENT_DISPATCHED: "Envío despachado",
  SHIPMENT_DELIVERED: "Envío entregado",
  LOCAL_DELIVERY_ZONE_CREATED: "Zona de entrega propia creada",
  LOCAL_DELIVERY_ZONE_UPDATED: "Zona de entrega propia actualizada",
  LOCAL_DELIVERY_ZONE_ARCHIVED: "Zona de entrega propia archivada",
  STOCK_LOCATION_ORIGIN_UPDATED: "Origen de despacho de bodega actualizado",
  STOCK_LOCATION_ORIGIN_SYNCED_AVEONLINE: "Origen de bodega sincronizado con Aveonline",

  // Facturación electrónica DIAN y finanzas
  TAX_INVOICE_PREPARED: "Factura electrónica preparada",
  TAX_INVOICE_ACCEPTED: "Factura electrónica aceptada",
  TAX_INVOICE_REJECTED: "Factura electrónica rechazada",
  TAX_INVOICE_MARKED_UNCERTAIN: "Factura marcada en estado incierto",
  CREDIT_NOTE_PREPARED: "Nota crédito preparada",
  CREDIT_NOTE_ACCEPTED: "Nota crédito aceptada",
  CREDIT_NOTE_REJECTED: "Nota crédito rechazada",
  CREDIT_NOTE_MARKED_UNCERTAIN: "Nota crédito marcada en estado incierto",
  TAX_DOCUMENT_XML_DOWNLOADED: "XML de documento fiscal descargado",
  FINANCE_CSV_EXPORTED: "Exportación de reporte financiero",

  // Canales omnicanal (Mercado Libre)
  CHANNEL_OAUTH_STARTED: "Inicio de autorización de canal",
  CHANNEL_OAUTH_FAILED: "Fallo en autorización de canal",
  CHANNEL_ACCOUNT_CONNECTED: "Cuenta de canal conectada",
  CHANNEL_ACCOUNT_RECONNECTED: "Cuenta de canal reconectada",
  CHANNEL_ACCOUNT_DISCONNECTED: "Desvinculación de cuenta de canal",
  CHANNEL_ACCOUNT_ACCESS_REVOKED: "Acceso de cuenta de canal revocado",
  CHANNEL_REMOTE_REVOCATION_CONFIRMED: "Revocación remota de canal confirmada",
  CHANNEL_TOKEN_REFRESHED: "Token de canal renovado",
  CHANNEL_TOKEN_REFRESH_FAILED: "Fallo al renovar token de canal",
  CHANNEL_LISTING_CREATED: "Publicación de canal creada",
  CHANNEL_OFFER_CREATED: "Oferta de canal creada",
  CHANNEL_OFFER_UPDATED: "Oferta de canal actualizada",
  CHANNEL_SYNC_ENQUEUED: "Sincronización de canal encolada",
  CHANNEL_SYNC_SUCCEEDED: "Sincronización de canal completada",
  CHANNEL_SYNC_RETRY_SCHEDULED: "Reintento de sincronización programado",
  CHANNEL_SYNC_FAILED: "Sincronización de canal fallida",
  CHANNEL_SYNC_UNCERTAIN: "Sincronización de canal incierta",
  CHANNEL_ORDER_SYNCHRONIZED: "Orden de canal sincronizada",
  CHANNEL_ORDER_RECONCILED: "Orden de canal conciliada",
  CHANNEL_ORDER_REVIEW_REQUIRED: "Orden de canal enviada a revisión",
  CHANNEL_ORDER_STOCK_RESERVED: "Inventario reservado para canal",
  CHANNEL_ORDER_STOCK_RELEASED: "Inventario liberado de canal",
  CHANNEL_ORDER_STOCK_FULFILLED: "Inventario descontado para canal",
  CHANNEL_ORDER_STOCK_ORIGIN_ASSIGNED: "Bodega asignada a orden de canal",
  CHANNEL_ORDER_STOCK_REVIEW_REQUIRED: "Inventario de canal enviado a revisión",
  CHANNEL_PACK_SYNCHRONIZED: "Paquete de canal sincronizado",
  CHANNEL_SHIPMENT_SYNCHRONIZED: "Envío de canal sincronizado",
  CHANNEL_LEDGER_ADJUSTMENT_APPEND: "Ajuste contable de canal registrado",

  // Contenido CMS, mediateca y redirecciones
  CMS_PAGE_CREATED: "Página CMS creada",
  CMS_PAGE_UPDATED: "Página CMS actualizada",
  CMS_PAGE_PUBLISHED: "Página CMS publicada",
  CMS_PAGE_SCHEDULED: "Página CMS programada",
  CMS_PAGE_ARCHIVED: "Página CMS archivada",
  CMS_BLOCK_CREATED: "Bloque CMS creado",
  CMS_BLOCKS_REORDERED: "Bloques CMS reordenados",
  CMS_BLOCK_VISIBILITY_UPDATED: "Visibilidad de bloque CMS actualizada",
  CMS_BLOCK_VERSION_CREATED: "Versión de bloque CMS creada",
  CMS_BLOCK_VERSION_PUBLISHED: "Versión de bloque CMS publicada",
  CMS_BLOCK_VERSION_SCHEDULED: "Versión de bloque CMS programada",
  CMS_MEDIA_CREATED: "Recurso multimedia cargado",
  CMS_MEDIA_UPDATED: "Recurso multimedia actualizado",
  CMS_MEDIA_ARCHIVED: "Recurso multimedia archivado",
  URL_REDIRECT_CREATED: "Redirección URL creada",
  URL_REDIRECT_UPDATED: "Redirección URL actualizada",
  URL_REDIRECT_ACTIVITY_UPDATED: "Estado de redirección URL actualizado",
  URL_REDIRECT_ARCHIVED: "Redirección URL archivada",

  // CRM, B2B y copiloto
  CRM_ORGANIZATION_CREATED: "Organización CRM creada",
  CRM_ORGANIZATION_UPDATED: "Organización CRM actualizada",
  CRM_ORGANIZATION_ARCHIVED: "Organización CRM archivada",
  CRM_CONTACT_CREATED: "Contacto CRM creado",
  CRM_CONTACT_UPDATED: "Contacto CRM actualizado",
  CRM_CONTACT_VERIFIED: "Contacto CRM verificado",
  CRM_CONTACT_SUPPRESSED: "Contacto anonimizado por privacidad",
  CRM_RETENTION_DEFERRED: "Retención de contacto diferida",
  CRM_DUPLICATES_DETECTED: "Detección de duplicados ejecutada",
  CRM_CONTACTS_MERGED: "Contactos CRM fusionados",
  CRM_IDENTITY_MERGE_REJECTED: "Fusión de contactos rechazada",
  CRM_CONTACT_MERGE_REVERSED: "Fusión de contactos revertida",
  CRM_ACTIVITY_CREATED: "Actividad CRM registrada",
  CRM_TASK_CREATED: "Tarea CRM creada",
  CRM_TASK_UPDATED: "Tarea CRM actualizada",
  B2B_PRICE_LIST_CREATED: "Lista de precios B2B creada",
  B2B_PRICE_LIST_UPDATED: "Lista de precios B2B actualizada",
  B2B_PRICE_LIST_ACTIVATED: "Lista de precios B2B activada",
  B2B_PRICE_LIST_ARCHIVED: "Lista de precios B2B archivada",
  B2B_PRICE_LIST_ITEM_UPSERTED: "Ítem de lista B2B guardado",
  B2B_PRICE_LIST_ITEM_REMOVED: "Ítem de lista B2B eliminado",
  B2B_ORGANIZATION_PRICE_LIST_ASSIGNED: "Lista B2B asignada a organización",
  B2B_PROPOSAL_VERSION_CREATED: "Versión de propuesta B2B creada",
  B2B_PROPOSAL_ISSUED: "Propuesta B2B emitida",
  B2B_PROPOSAL_CANCELLED: "Propuesta B2B cancelada",
  B2B_OPPORTUNITY_CLOSED: "Oportunidad B2B cerrada",
  B2B_COPILOT_RUN_REQUESTED: "Consulta al copiloto B2B iniciada",
  B2B_COPILOT_RUN_SUCCEEDED: "Consulta al copiloto B2B completada",
  B2B_COPILOT_RUN_FAILED: "Consulta al copiloto B2B fallida",

  // Marketing, comunicaciones y ciclo de vida
  EMAIL_TEMPLATE_DRAFT_CREATED: "Borrador de plantilla de correo creado",
  EMAIL_TEMPLATE_PUBLISHED: "Plantilla de correo publicada",
  NEWSLETTER_SUBSCRIBER_UNSUBSCRIBED: "Baja de suscriptor del boletín",
  CUSTOMER_SEGMENT_CREATED: "Segmento de clientes creado",
  CUSTOMER_SEGMENT_UPDATED: "Segmento de clientes actualizado",
  CUSTOMER_SEGMENT_ACTIVATED: "Segmento de clientes activado",
  CUSTOMER_SEGMENT_ARCHIVED: "Segmento de clientes archivado",
  CUSTOMER_SEGMENT_REFRESHED: "Segmento de clientes recalculado",
  LIFECYCLE_JOURNEY_CREATED: "Recorrido de ciclo de vida creado",
  LIFECYCLE_JOURNEY_UPDATED: "Recorrido de ciclo de vida actualizado",
  LIFECYCLE_JOURNEY_ACTIVATED: "Recorrido de ciclo de vida activado",
  LIFECYCLE_JOURNEY_PAUSED: "Recorrido de ciclo de vida pausado",
  LIFECYCLE_JOURNEY_RESUMED: "Recorrido de ciclo de vida reanudado",
  LIFECYCLE_JOURNEY_ARCHIVED: "Recorrido de ciclo de vida archivado",

  // Posventa, soporte, garantías y reseñas
  RETURN_REQUEST_APPROVE: "Retracto o cambio aprobado",
  RETURN_REQUEST_REJECT: "Retracto o cambio rechazado",
  RETURN_REQUEST_RECEIVE: "Devolución recibida en bodega",
  RETURN_REQUEST_COMPLETE: "Retracto o cambio completado",
  RETURN_REQUEST_CANCEL: "Retracto o cambio cancelado",
  WARRANTY_CLAIM_UNDER_REVIEW: "Garantía puesta en revisión técnica",
  WARRANTY_CLAIM_APPROVE: "Garantía aprobada",
  WARRANTY_CLAIM_REJECT: "Garantía rechazada",
  WARRANTY_CLAIM_RESOLVE: "Garantía resuelta",
  WARRANTY_CLAIM_CANCEL: "Garantía cancelada",
  SUPPORT_TICKET_REPLIED: "Respuesta enviada a solicitud PQR",
  SUPPORT_TICKET_CLOSED: "Solicitud PQR cerrada",
  REVIEW_PUBLISHED: "Reseña publicada",
  REVIEW_REJECTED: "Reseña rechazada",
  REVIEW_FEATURED_UPDATED: "Estado destacado de reseña actualizado",
};

export const auditTargetTypeLabels: Readonly<Record<string, string>> = {
  AdminHelpFeedback: "Comentario de ayuda",
  AdminHelpProgress: "Progreso de guía operativa",
  AdminRecoveryCode: "Códigos de recuperación",
  AdminReleaseNote: "Novedad operativa",
  AdminUser: "Usuario administrativo",
  BlockedIdentity: "Identidad bloqueada",
  Brand: "Marca",
  Bundle: "Paquete promocional",
  Cart: "Carrito",
  Category: "Categoría",
  ChannelAccount: "Cuenta de canal de venta",
  ChannelLedgerEntry: "Movimiento contable de canal",
  ChannelListing: "Publicación de canal",
  ChannelOAuthAttempt: "Autorización de canal",
  ChannelOffer: "Oferta de canal",
  ChannelOrder: "Orden de canal",
  ChannelPack: "Paquete de canal",
  ChannelShipment: "Envío de canal",
  ChannelSyncJob: "Trabajo de sincronización de canal",
  CmsBlockVersion: "Versión de bloque CMS",
  CmsMedia: "Recurso multimedia",
  CmsPage: "Página CMS",
  CmsSectionBlock: "Bloque CMS",
  Contact: "Contacto CRM",
  ContactActivity: "Actividad CRM",
  Coupon: "Cupón",
  CreditNote: "Nota crédito",
  CustomerSegment: "Segmento de clientes",
  EmailTemplateOverride: "Plantilla de correo",
  FinanceReport: "Reporte financiero",
  IdentityMergeCandidate: "Candidata de fusión CRM",
  IntegrationCredential: "Credencial de integración",
  LifecycleJourney: "Recorrido de ciclo de vida",
  LocalDeliveryZone: "Zona de entrega propia",
  MetaCapiEvent: "Evento Meta CAPI",
  MetaCatalogFeed: "Catálogo Meta",
  Notification: "Notificación operativa",
  Opportunity: "Oportunidad B2B",
  OpportunityCopilotRun: "Consulta de copiloto B2B",
  OpportunityProposal: "Propuesta B2B",
  Order: "Pedido",
  OrderFulfillment: "Alistamiento de pedido",
  OrderRefund: "Reembolso",
  Organization: "Organización CRM",
  PaymentAttempt: "Intento de pago",
  PaymentTransaction: "Transacción de pago",
  PriceList: "Lista de precios B2B",
  PriceListItem: "Ítem de lista B2B",
  Product: "Producto",
  ProductAttributeValue: "Atributo de producto",
  ProductCompatibility: "Compatibilidad de producto",
  ProductMedia: "Medio de producto",
  ProductVariant: "Variante de producto",
  RemittanceBatch: "Lote de remesa contraentrega",
  ReturnRequest: "Solicitud de retracto o cambio",
  Review: "Reseña de producto",
  Shipment: "Envío",
  ShipmentPackage: "Bulto de envío",
  StockLocation: "Bodega de inventario",
  StoreCreditAccount: "Cuenta de saldo a favor",
  StoreSettings: "Configuración de tienda",
  SupportTicket: "Solicitud de soporte PQR",
  Task: "Tarea CRM",
  TaxInvoice: "Factura electrónica",
  UrlRedirect: "Redirección URL",
  WarrantyClaim: "Reclamo de garantía",
  WholesaleTier: "Escala mayorista",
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
