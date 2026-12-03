import {
  adminPermissions,
  adminRing,
  adminRoles,
  hasAdminPermission,
  type AdminPermission,
  type AdminRing,
  type AdminRoleValue,
} from "./rbac.js";

export type AdminHelpArea =
  "operacion" | "comercial" | "pedidos" | "clientes" | "finanzas" | "sistema";

export interface AdminHelpGuide {
  readonly id: string;
  readonly area: AdminHelpArea;
  readonly title: string;
  readonly summary: string;
  readonly routeHref: string;
  readonly requiredPermission: AdminPermission | null;
  readonly requiresStepUpMfa: boolean;
  readonly steps: readonly string[];
  readonly securityNotes: readonly string[];
  readonly keywords: readonly string[];
}

export interface AdminContextualHelpEntry {
  readonly routePrefix: string;
  readonly area: AdminHelpArea;
  readonly title: string;
  readonly purpose: string;
  readonly requiresStepUpMfa: boolean;
  readonly requiredPermission: AdminPermission | null;
  readonly checklist: readonly string[];
  readonly securityTip: string;
  readonly relatedGuideId: string;
}

export interface AdminRoleMatrixRow {
  readonly role: AdminRoleValue;
  readonly ring: AdminRing;
  readonly areas: Readonly<{
    operacion: boolean;
    catalogo: boolean;
    preciosYVenta: boolean;
    pedidosYLogistica: boolean;
    posventaYResenas: boolean;
    crmYCrecimiento: boolean;
    b2b: boolean;
    finanzas: boolean;
    contenidoYConfig: boolean;
    canalesEIntegraciones: boolean;
    usuariosYAuditoria: boolean;
  }>;
  readonly canUseStepUpMfa: true;
  readonly permissionCount: number;
}

export const adminHelpAreaLabels: Readonly<Record<AdminHelpArea, string>> = {
  operacion: "Dashboard y operación",
  comercial: "Comercial y catálogo",
  pedidos: "Pedidos, envíos y posventa",
  clientes: "Clientes, CRM y crecimiento",
  finanzas: "Finanzas, canales y facturación",
  sistema: "Contenido, configuración y gobierno",
};

export const adminHelpGuides: readonly AdminHelpGuide[] = [
  {
    id: "playbook-operacion-diaria",
    area: "operacion",
    title: "Rutina diaria: Dashboard, Bandeja de hoy y Notificaciones",
    summary:
      "Revisa el pulso comercial e insights en /admin, atiende colas accionables en /admin/hoy y gestiona tus alertas en /admin/notificaciones.",
    routeHref: "/admin/hoy",
    requiredPermission: "dashboard:read",
    requiresStepUpMfa: true,
    steps: [
      "Revisa /admin (Dashboard) para consultar ingresos, conversión comercial e insights clave del periodo.",
      "Abre /admin/hoy (Bandeja de hoy) al iniciar turno para priorizar pedidos pagados por alistar, envíos vencidos, pagos manuales y reembolsos.",
      "Abre /admin/notificaciones para filtrar alertas críticas o sin leer y márcalas como leídas solo después de verificar el caso vinculado.",
    ],
    securityNotes: [
      "Las alertas ocultan PII innecesaria y filtran automáticamente las colas según tu rol RBAC.",
      "Tu lectura individual queda registrada en el historial de auditoría sin afectar la bandeja de otros operadores.",
    ],
    keywords: [
      "dashboard",
      "insights",
      "hoy",
      "bandeja",
      "alertas",
      "notificaciones",
      "conversion",
      "turno",
      "rutina",
    ],
  },
  {
    id: "playbook-catalogo-stock-wac",
    area: "comercial",
    title: "Gestión de catálogo, variantes y ajuste rápido de stock",
    summary:
      "Crea productos con opciones de variante, valida GTIN/MPN, sube medios R2 y ajusta inventario con trazabilidad WAC.",
    routeHref: "/admin/catalogo",
    requiredPermission: "catalog:read",
    requiresStepUpMfa: true,
    steps: [
      "Filtra por estado o visibilidad en tienda desde /admin/catalogo y abre la ficha /admin/catalogo/[id].",
      "Usa /admin/inventario o el editor compacto por variante para ajustar existencias físicas y colchón de seguridad en productos no serializados; cuando el stock llegue a 0 se normaliza el costo.",
      "Para variantes con seguimiento por Serial o IMEI, registra ingresos mediante órdenes de compra o importación controlada.",
      "Confirma que el chip de visibilidad indique En tienda antes de lanzar campañas o enlaces desde el CMS.",
    ],
    securityNotes: [
      "Toda mutación de catálogo o stock exige MFA TOTP reciente (máximo 10 minutos) y deja rastro antes/después.",
      "Los cambios de slug o estado invalidan de inmediato las etiquetas de caché en tienda y feeds.",
    ],
    keywords: [
      "catalogo",
      "inventario",
      "variante",
      "stock",
      "colchon",
      "wac",
      "serial",
      "imei",
      "medios",
      "gtin",
    ],
  },
  {
    id: "playbook-precios-venta-asistida",
    area: "comercial",
    title: "Escalas mayoristas, cupones, bundles y venta asistida",
    summary:
      "Configura precios en pesos COP enteros con precedencia clara y genera carritos asistidos de un solo uso.",
    routeHref: "/admin/cupones",
    requiredPermission: "pricing:read",
    requiresStepUpMfa: true,
    steps: [
      "Define escalas mayoristas en /admin/mayorista respetando la precedencia variante > producto > categoría > global.",
      "Para campañas promocionales, crea cupones en /admin/cupones y combos en /admin/paquetes con vigencia exacta en hora Bogotá.",
      "En /admin/venta-asistida arma el carrito para el cliente y entrega el enlace de pago único (/pagar/[token]).",
    ],
    securityNotes: [
      "Los valores monetarios se guardan con precisión entera exacta en pesos COP para evitar errores de redondeo.",
      "Los enlaces de venta asistida expiran automáticamente y solo conservan el hash en base de datos.",
    ],
    keywords: ["precios", "mayorista", "cupones", "paquetes", "bundles", "venta asistida", "pagar"],
  },
  {
    id: "playbook-pedidos-despacho-seriales",
    area: "pedidos",
    title: "Alistamiento, asignación de seriales/IMEI y guías multi-bulto",
    summary:
      "Valida pagos confirmados, asigna unidades serializadas por envío y genera guías con control idempotente.",
    routeHref: "/admin/pedidos",
    requiredPermission: "orders:read",
    requiresStepUpMfa: true,
    steps: [
      "Abre el pedido en /admin/pedidos/[id] y confirma que el estado financiero esté PAID antes de despachar.",
      "Si el producto requiere serial o IMEI, asigna cada unidad al envío y bodega exactos antes de marcar SHIPPED.",
      "En entregas locales o multi-bulto, verifica bultos e ítems en /admin/logistica antes de emitir la guía.",
    ],
    securityNotes: [
      "Una unidad serializada asignada a un envío despachado queda inmutable en kardex.",
      "Si una transportadora devuelve timeout incierto, concilia el estado antes de reintentar para no duplicar guías.",
    ],
    keywords: ["pedidos", "serial", "imei", "envios", "logistica", "guias", "despacho"],
  },
  {
    id: "playbook-posventa-rma-pqr",
    area: "pedidos",
    title: "Retracto (5 días hábiles CO), garantías, PQR y reseñas",
    summary:
      "Calcula ventanas legales con los 18 festivos oficiales de Colombia, tramita reembolsos exactos y modera reseñas verificadas.",
    routeHref: "/admin/soporte",
    requiredPermission: "postsale:read",
    requiresStepUpMfa: true,
    steps: [
      "En /admin/retractos revisa solicitudes de retracto por línea entregada y valida el plazo de 5 días hábiles.",
      "En /admin/garantias registra la recepción de la unidad devuelta antes de aprobar reemplazo o reembolso.",
      "Atiende PQR en /admin/soporte dentro de los SLA colombianos (10/15 días hábiles) y modera reseñas en /admin/resenas.",
    ],
    securityNotes: [
      "Solo las reseñas vinculadas a un pedido entregado pueden aprobarse o marcarse como destacadas en portada.",
      "La aprobación financiera de devoluciones sincroniza el reembolso en la misma transacción.",
    ],
    keywords: ["soporte", "retractos", "ley 1480", "garantias", "pqr", "resenas", "reembolso"],
  },
  {
    id: "playbook-crm-newsletter-b2b",
    area: "clientes",
    title: "CRM 360, suscriptores de newsletter, lifecycle y canal B2B",
    summary:
      "Administra contactos con máscara PII, fusiona duplicados de forma reversible y emite propuestas B2B con precios congelados.",
    routeHref: "/admin/crm",
    requiredPermission: "crm:read",
    requiresStepUpMfa: true,
    steps: [
      "Consulta la ficha 360 en /admin/crm/[contactId] para revisar identidades verificadas, consentimientos y tareas.",
      "Gestiona bajas de boletín en /admin/newsletter y campañas automatizadas en /admin/segmentos y /admin/lifecycle.",
      "En /admin/b2b crea listas de precios activas, prepara versiones de propuesta y usa el Copiloto 0-PII para priorizar.",
    ],
    securityNotes: [
      "La fusión o supresión de identidades CRM (Ley 1581) está restringida al Anillo 1 con MFA reciente.",
      "Las propuestas B2B sellan precios e impuestos al emitirse y generan un carrito aislado sin cupones genéricos.",
    ],
    keywords: ["crm", "newsletter", "fidelizacion", "segmentos", "lifecycle", "b2b", "ley 1581"],
  },
  {
    id: "playbook-finanzas-rfm-canales",
    area: "finanzas",
    title: "Finanzas netas, tope 3.500 UVT, RFM/LTV y canales",
    summary:
      "Concilia ingresos reales descontando anulaciones y reembolsos, vigila el umbral UVT y supervisa Mercado Libre / Meta.",
    routeHref: "/admin/finanzas",
    requiredPermission: "finance:read",
    requiresStepUpMfa: true,
    steps: [
      "Revisa en /admin/finanzas el margen neto y la barra de vigilancia diaria frente a 3.500 UVT.",
      "Analiza cohortes de clientes en /admin/analitica-rfm y exporta reportes CSV con neutralización automática de fórmulas.",
      "Supervisa cuentas OAuth, publicaciones y ledger omnicanal en /admin/canales y la bóveda en /admin/integraciones.",
    ],
    securityNotes: [
      "La rotación o lectura de secretos en bóveda exige Anillo 1 y step-up MFA vigente.",
      "En respuestas inciertas de canales o pasarelas, ejecuta conciliación antes de reintentar cobros o envíos.",
    ],
    keywords: ["finanzas", "uvt", "rfm", "ltv", "pagos", "facturacion", "canales", "integraciones"],
  },
  {
    id: "playbook-cms-live-edit-configuracion",
    area: "sistema",
    title: "Contenido CMS, tokens vivos, modo edición y versión de privacidad",
    summary:
      "Edita bloques con tokens {{...}}, activa el modo edición en tienda y recuerda actualizar la versión de privacidad cuando corresponda.",
    routeHref: "/admin/paginas",
    requiredPermission: "content:read",
    requiresStepUpMfa: true,
    steps: [
      "Administra páginas y bloques en /admin/paginas usando tokens como {{whatsapp}}, {{correo}} o {{promesa_entrega}}.",
      "Gestiona activos en /admin/medios, reglas SEO en /admin/redirecciones y activa el Modo edición en tienda para saltar directo desde zonas [data-cms-key].",
      "Cuando cambies textos legales o de privacidad, incrementa privacyPolicyVersion en /admin/configuracion para pedir nuevo consentimiento Ley 1581.",
    ],
    securityNotes: [
      "El modo edición opt-in requiere sesión administrativa MFA (aal2) + content:write y jamás altera la caché pública anónima.",
      "Cada cambio guardado en StoreSettings invalida al instante tienda, cabecera, pie, CMS y documentos legales.",
    ],
    keywords: [
      "paginas",
      "medios",
      "redirecciones",
      "cms",
      "live edit",
      "configuracion",
      "tokens",
      "privacidad",
      "cookies",
    ],
  },
  {
    id: "playbook-gobierno-seguridad-salud",
    area: "sistema",
    title: "Seguridad propia MFA, usuarios, auditoría y salud operativa",
    summary:
      "Mantén tus códigos de respaldo, audita mutaciones sensibles y verifica respaldos GPG y simulacros DR.",
    routeHref: "/admin/seguridad",
    requiredPermission: "security:read_own",
    requiresStepUpMfa: true,
    steps: [
      "Verifica tu estado MFA TOTP en /admin/seguridad y renueva códigos de respaldo si usaste alguno.",
      "En /admin/usuarios (Anillo 1) invita operadores respetando reglas entre anillos y suspende cuentas comprometidas.",
      "Revisa /admin/auditoria (incluyendo alertas selfDealing) y verifica respaldos R2 y DR en /admin/salud.",
    ],
    securityNotes: [
      "Las sesiones administrativas expiran tras 30 minutos de inactividad y 12 horas absolutas.",
      "Ningún operador puede modificar su propio rol ni asignar roles de igual o superior anillo salvo SUPERADMIN.",
    ],
    keywords: ["seguridad", "mfa", "totp", "usuarios", "auditoria", "salud", "backup", "dr"],
  },
];

export const adminContextualHelpByPrefix: readonly AdminContextualHelpEntry[] = [
  {
    routePrefix: "/admin/hoy",
    area: "operacion",
    title: "Bandeja de hoy",
    purpose:
      "Concentra el trabajo accionable del día: pedidos pagados por alistar, envíos fuera de promesa, pagos manuales y reembolsos.",
    requiresStepUpMfa: false,
    requiredPermission: "dashboard:read",
    checklist: [
      "Atiende primero los pedidos pagados por alistar y envíos fuera de promesa.",
      "Revisa pagos manuales, reembolsos y eventos fallidos de integración antes de cerrar turno.",
    ],
    securityTip: "Las colas visibles se filtran automáticamente según tu rol RBAC sin PII cruda.",
    relatedGuideId: "playbook-operacion-diaria",
  },
  {
    routePrefix: "/admin/notificaciones",
    area: "operacion",
    title: "Notificaciones operativas",
    purpose:
      "Buzón dedicado de alertas operativas filtrables por severidad y estado de lectura individual.",
    requiresStepUpMfa: true,
    requiredPermission: "dashboard:read",
    checklist: [
      "Prioriza alertas críticas y de atención usando los filtros superiores.",
      "Marca cada notificación como leída (o todas en lote) tras confirmar el registro enlazado.",
    ],
    securityTip: "El contador de la barra lateral refleja solo alertas autorizadas para tu rol.",
    relatedGuideId: "playbook-operacion-diaria",
  },
  {
    routePrefix: "/admin/dashboard",
    area: "operacion",
    title: "Dashboard comercial",
    purpose:
      "Esta ruta redirige al Dashboard principal (/admin) conservando el periodo seleccionado.",
    requiresStepUpMfa: false,
    requiredPermission: "dashboard:read",
    checklist: ["Consulta el tablero ejecutivo, insights y conversión directamente en /admin."],
    securityTip: "Los contadores son agregados diarios monotónicos sin rastreo individual.",
    relatedGuideId: "playbook-operacion-diaria",
  },
  {
    routePrefix: "/admin/categorias",
    area: "comercial",
    title: "Categorías y marcas del catálogo",
    purpose:
      "Crea, organiza y archiva el árbol de categorías y las marcas que clasifican el catálogo y la tienda.",
    requiresStepUpMfa: true,
    requiredPermission: "catalog:read",
    checklist: [
      "Usa slugs limpios en minúsculas para conservar URLs SEO estables en /categoria y /marca.",
      "Antes de archivar una categoría o marca, reasigna primero sus productos o subcategorías activas.",
    ],
    securityTip:
      "Los cambios requieren catalog:write con MFA reciente (≤ 10 min) e invalidan de inmediato la caché de tienda.",
    relatedGuideId: "playbook-catalogo-stock-wac",
  },
  {
    routePrefix: "/admin/inventario",
    area: "comercial",
    title: "Inventario y alertas de stock",
    purpose:
      "Consulta disponibilidad por variante y bodega, y ajusta existencias y colchones de seguridad.",
    requiresStepUpMfa: true,
    requiredPermission: "catalog:read",
    checklist: [
      "Compara stock físico, comprometido, colchón y disponible antes de ajustar.",
      "Registra un motivo operativo claro y confirma el disponible proyectado antes de guardar.",
    ],
    securityTip:
      "Los ajustes exigen catalog:write, MFA reciente e idempotencia; las variantes serializadas se gestionan desde Logística.",
    relatedGuideId: "playbook-catalogo-stock-wac",
  },
  {
    routePrefix: "/admin/catalogo/nuevo",
    area: "comercial",
    title: "Crear nuevo producto",
    purpose: "Registra un nuevo producto, variantes iniciales, precios COP y categoría.",
    requiresStepUpMfa: true,
    requiredPermission: "catalog:write",
    checklist: [
      "Define nombre, marca, categoría, grupo tributario y variante inicial con SKU válido.",
      "Valida GTIN/EAN reales y configuración de seriales/IMEI antes de publicar.",
    ],
    securityTip:
      "Crear productos exige permiso catalog:write, step-up MFA vigente y registro de auditoría.",
    relatedGuideId: "playbook-catalogo-stock-wac",
  },
  {
    routePrefix: "/admin/catalogo/",
    area: "comercial",
    title: "Detalle y edición de producto",
    purpose: "Consulta atributos, variantes, medios R2 y ajusta inventario rápido por bodega.",
    requiresStepUpMfa: true,
    requiredPermission: "catalog:read",
    checklist: [
      "Verifica visibilidad y stock vendible antes de publicar cambios.",
      "Usa el editor compacto de stock solo en variantes sin Serial/IMEI obligatorio.",
    ],
    securityTip:
      "Guardar cambios exige permiso catalog:write, step-up MFA vigente e invalida la caché de producto/categoría/marca.",
    relatedGuideId: "playbook-catalogo-stock-wac",
  },
  {
    routePrefix: "/admin/catalogo",
    area: "comercial",
    title: "Catálogo e inventario",
    purpose: "Administra productos, categorías, marcas, proveedores, compras e importación CSV.",
    requiresStepUpMfa: true,
    requiredPermission: "catalog:read",
    checklist: [
      "Valida GTIN/EAN reales y estado de variantes activas.",
      "Recepciona compras para recalcular el costo promedio ponderado (WAC) automáticamente en pesos COP.",
    ],
    securityTip: "No es posible archivar productos o bodegas con existencias o pedidos abiertos.",
    relatedGuideId: "playbook-catalogo-stock-wac",
  },
  {
    routePrefix: "/admin/cupones",
    area: "comercial",
    title: "Cupones promocionales",
    purpose:
      "Configura códigos de descuento en porcentaje o pesos COP enteros con vigencia Bogotá y topes de redención.",
    requiresStepUpMfa: true,
    requiredPermission: "pricing:read",
    checklist: [
      "Confirma vigencia en hora Bogotá y topes totales y por cliente antes de activar un cupón.",
      "Revisa exclusiones por producto o categoría antes de publicar la campaña.",
    ],
    securityTip: "Toda cifra se valida con precisión entera exacta en pesos COP y MFA reciente.",
    relatedGuideId: "playbook-precios-venta-asistida",
  },
  {
    routePrefix: "/admin/mayorista",
    area: "comercial",
    title: "Escalas mayoristas",
    purpose:
      "Administra precios por volumen respetando la precedencia variante > producto > categoría > global.",
    requiresStepUpMfa: true,
    requiredPermission: "pricing:read",
    checklist: [
      "Verifica que el precio unitario por escala conserve margen sobre el costo WAC.",
      "Confirma que no existan escalas duplicadas para la misma referencia y cantidad mínima.",
    ],
    securityTip: "Las escalas se persisten en pesos COP enteros con auditoría y step-up MFA.",
    relatedGuideId: "playbook-precios-venta-asistida",
  },
  {
    routePrefix: "/admin/paquetes",
    area: "comercial",
    title: "Paquetes y bundles",
    purpose:
      "Define combos de productos con precio especial o descuento entero manteniendo protección de carritos activos.",
    requiresStepUpMfa: true,
    requiredPermission: "pricing:read",
    checklist: [
      "Evita cambiar la composición de paquetes presentes en carritos activos; archiva y crea uno nuevo.",
      "Comprueba disponibilidad de todos los SKU componentes antes de activar el paquete.",
    ],
    securityTip: "La creación, edición y archivo requieren pricing:write con MFA reciente.",
    relatedGuideId: "playbook-precios-venta-asistida",
  },
  {
    routePrefix: "/admin/venta-asistida",
    area: "comercial",
    title: "Venta asistida",
    purpose: "Arma carritos asistidos y emite enlaces de pago únicos (/pagar/[token]).",
    requiresStepUpMfa: true,
    requiredPermission: "sales:read",
    checklist: [
      "Verifica disponibilidad real antes de compartir el enlace al cliente.",
      "Recuerda que el enlace se invalida al completarse o expirar.",
    ],
    securityTip: "Nunca envíes tokens crudos en notas públicas ni bitácoras.",
    relatedGuideId: "playbook-precios-venta-asistida",
  },
  {
    routePrefix: "/admin/pedidos/",
    area: "pedidos",
    title: "Ficha integral del pedido",
    purpose: "Muestra línea de tiempo, bultos, pagos, reembolsos y asignación de Serial/IMEI.",
    requiresStepUpMfa: true,
    requiredPermission: "orders:read",
    checklist: [
      "Valida paymentStatus PAID antes de iniciar despacho.",
      "Asigna seriales exactos por bodega antes de marcar SHIPPED.",
    ],
    securityTip:
      "Los reembolsos de posventa se aprueban desde el flujo RMA para mantener cuadre exacto.",
    relatedGuideId: "playbook-pedidos-despacho-seriales",
  },
  {
    routePrefix: "/admin/pedidos",
    area: "pedidos",
    title: "Pedidos",
    purpose: "Supervisa órdenes retail y B2B con filtros de pago y cumplimiento.",
    requiresStepUpMfa: false,
    requiredPermission: "orders:read",
    checklist: [
      "Filtra pedidos pagados sin alistar para reducir tiempos de despacho.",
      "Abre cada ficha para verificar entregas parciales o comprobantes.",
    ],
    securityTip: "La información de destinatario se muestra enmascarada según tu rol.",
    relatedGuideId: "playbook-pedidos-despacho-seriales",
  },
  {
    routePrefix: "/admin/logistica",
    area: "pedidos",
    title: "Logística y entregas locales",
    purpose:
      "Gestiona alistamiento multi-bulto, emisión idempotente de guías y zonas de entrega propia en Bogotá (DANE).",
    requiresStepUpMfa: true,
    requiredPermission: "fulfillment:read",
    checklist: [
      "Verifica dimensiones, peso y contenido por bulto antes de emitir guía.",
      "Ante un resultado incierto de transportadora, ejecuta conciliación primero.",
    ],
    securityTip:
      "Las zonas de entrega propia validan municipios DANE y cobertura geográfica en servidor.",
    relatedGuideId: "playbook-pedidos-despacho-seriales",
  },
  {
    routePrefix: "/admin/soporte",
    area: "pedidos",
    title: "Soporte y PQR",
    purpose:
      "Atiende tickets, peticiones, quejas y reclamos con seguimiento de vencimiento SLA en días hábiles CO.",
    requiresStepUpMfa: true,
    requiredPermission: "postsale:read",
    checklist: [
      "Prioriza tickets con SLA vencido o próximo a vencer (10 días hábiles consultas / 15 días reclamos).",
      "Documenta la resolución y el canal antes de pasar el ticket a resuelto o cerrado.",
    ],
    securityTip: "Responder o cambiar estado de PQR exige postsale:write y step-up MFA vigente.",
    relatedGuideId: "playbook-posventa-rma-pqr",
  },
  {
    routePrefix: "/admin/retractos",
    area: "pedidos",
    title: "Retractos y cambios (Ley 1480)",
    purpose:
      "Gestiona devoluciones y cambios dentro de la ventana legal colombiana con reembolso atómico.",
    requiresStepUpMfa: true,
    requiredPermission: "postsale:read",
    checklist: [
      "Valida los 5 días hábiles desde la entrega usando el calendario oficial de festivos de Colombia.",
      "Registra la recepción física del artículo antes de aprobar el reembolso o cambio.",
    ],
    securityTip:
      "Aprobar devoluciones sincroniza el reembolso en la misma transacción con MFA vigente.",
    relatedGuideId: "playbook-posventa-rma-pqr",
  },
  {
    routePrefix: "/admin/garantias",
    area: "pedidos",
    title: "Garantías por serial e IMEI",
    purpose:
      "Evalúa reclamos técnicos vinculados a seriales despachados y coordina reparación, reposición o devolución.",
    requiresStepUpMfa: true,
    requiredPermission: "postsale:read",
    checklist: [
      "Confirma el serial o IMEI devuelto y su trazabilidad de despacho antes de emitir decisión.",
      "Documenta el diagnóstico técnico en la nota de moderación para auditoría.",
    ],
    securityTip: "Las transiciones de garantía exigen postsale:write y step-up MFA vigente.",
    relatedGuideId: "playbook-posventa-rma-pqr",
  },
  {
    routePrefix: "/admin/resenas",
    area: "pedidos",
    title: "Reseñas verificadas",
    purpose: "Modera opiniones de compras entregadas y marca reseñas destacadas en portada.",
    requiresStepUpMfa: true,
    requiredPermission: "reviews:read",
    checklist: [
      "Publica o rechaza reseñas pendientes tras revisar su contenido.",
      "Usa el selector Destacada para actualizar la vitrina de inicio al instante.",
    ],
    securityTip: "Solo compras entregadas y moderadas alimentan las estrellas y JSON-LD público.",
    relatedGuideId: "playbook-posventa-rma-pqr",
  },
  {
    routePrefix: "/admin/crm/",
    area: "clientes",
    title: "Ficha 360 de contacto",
    purpose:
      "Consulta identidades verificadas, consentimientos Ley 1581, actividad y oportunidades B2B.",
    requiresStepUpMfa: true,
    requiredPermission: "crm:read",
    checklist: [
      "Verifica el nivel de identidad antes de atender solicitudes sensibles.",
      "Registra actividades o tareas sin guardar datos confidenciales de pago.",
    ],
    securityTip: "La supresión Hábeas Data está reservada al Anillo 1 y redacta todo el linaje.",
    relatedGuideId: "playbook-crm-newsletter-b2b",
  },
  {
    routePrefix: "/admin/crm",
    area: "clientes",
    title: "CRM 360 e identidades",
    purpose: "Administra organizaciones, contactos, tareas y fusiones reversibles de duplicados.",
    requiresStepUpMfa: true,
    requiredPermission: "crm:read",
    checklist: [
      "Revisa candidatas de duplicado antes de ejecutar fusiones manuales.",
      "Respeta bloqueos por obligaciones financieras o posventa abiertas al suprimir.",
    ],
    securityTip: "Fusión y supresión requieren permiso de Anillo 1 y step-up MFA.",
    relatedGuideId: "playbook-crm-newsletter-b2b",
  },
  {
    routePrefix: "/admin/newsletter",
    area: "clientes",
    title: "Suscriptores de newsletter",
    purpose: "Consulta suscriptores activos/dados de baja con evidencia Ley 1581 y baja en 1 clic.",
    requiresStepUpMfa: true,
    requiredPermission: "crm:read",
    checklist: [
      "Verifica consentimiento activo antes de campañas externas.",
      "Tramita bajas manuales solicitadas por soporte respetando supresión duradera.",
    ],
    securityTip: "Los correos y nombres permanecen enmascarados en la interfaz administrativa.",
    relatedGuideId: "playbook-crm-newsletter-b2b",
  },
  {
    routePrefix: "/admin/carritos-abandonados",
    area: "clientes",
    title: "Carritos abandonados",
    purpose:
      "Supervisa carritos detectados, recordatorios enviados y conversiones recuperadas respetando consentimiento.",
    requiresStepUpMfa: false,
    requiredPermission: "crm:read",
    checklist: [
      "Verifica la tasa de recuperación y detecta bloqueos por supresión o falta de consentimiento.",
      "Coordina con Comunicaciones y Segmentos los ajustes de mensajes de recordatorio.",
    ],
    securityTip:
      "Cada recordatorio valida consentimiento Ley 1581 y bajas RFC 8058 antes de despachar.",
    relatedGuideId: "playbook-crm-newsletter-b2b",
  },
  {
    routePrefix: "/admin/fidelizacion",
    area: "clientes",
    title: "Lealtad y referidos",
    purpose: "Supervisa el libro inmutable de puntos y las atribuciones verificables de referidos.",
    requiresStepUpMfa: false,
    requiredPermission: "crm:read",
    checklist: [
      "Verifica reversiones de puntos tras reembolsos o anulaciones.",
      "Comprueba que no existan autorreferidos ni recompensas sobre pedidos cancelados.",
    ],
    securityTip: "Los correos permanecen enmascarados en el servidor y el libro es append-only.",
    relatedGuideId: "playbook-crm-newsletter-b2b",
  },
  {
    routePrefix: "/admin/segmentos",
    area: "clientes",
    title: "Segmentos auditables",
    purpose:
      "Define segmentos por métricas RFM y registra membresías append-only con consentimiento.",
    requiresStepUpMfa: true,
    requiredPermission: "crm:read",
    checklist: [
      "Prueba la definición en borrador antes de activar el segmento.",
      "Recuerda que las definiciones se congelan al pasar a ACTIVE.",
    ],
    securityTip:
      "La revocación de consentimiento saca y cancela envíos pendientes automáticamente.",
    relatedGuideId: "playbook-crm-newsletter-b2b",
  },
  {
    routePrefix: "/admin/lifecycle",
    area: "clientes",
    title: "Ciclo de vida (Journeys)",
    purpose: "Orquesta secuencias de correo por evento de segmento con pausas y bajas seguras.",
    requiresStepUpMfa: true,
    requiredPermission: "crm:read",
    checklist: [
      "Valida variables permitidas en cada paso antes de activar el journey.",
      "Usa Pausa para diferir envíos sin generar fallos definitivos.",
    ],
    securityTip: "El outbox de lifecycle nunca transporta PII en claro.",
    relatedGuideId: "playbook-crm-newsletter-b2b",
  },
  {
    routePrefix: "/admin/b2b/",
    area: "clientes",
    title: "Detalle de oportunidad B2B",
    purpose:
      "Gestiona versiones de propuesta, listas asignadas y recomendaciones del Copiloto 0-PII.",
    requiresStepUpMfa: true,
    requiredPermission: "b2b:read",
    checklist: [
      "Verifica precios de lista y vigencia antes de emitir una versión.",
      "Revisa los motivos cerrados del Copiloto antes de enviar seguimiento.",
    ],
    securityTip: "El enlace público usa token de 256 bits guardado solo como hash SHA-256.",
    relatedGuideId: "playbook-crm-newsletter-b2b",
  },
  {
    routePrefix: "/admin/b2b",
    area: "clientes",
    title: "Canal B2B y listas de precios",
    purpose: "Administra oportunidades corporativas, listas de precios B2B y propuestas selladas.",
    requiresStepUpMfa: true,
    requiredPermission: "b2b:read",
    checklist: [
      "Activa listas de precios después de verificar techo contra catálogo.",
      "Vigila oportunidades próximas a vencer en el tablero.",
    ],
    securityTip: "Gemini recibe únicamente agregados numéricos sin datos personales.",
    relatedGuideId: "playbook-crm-newsletter-b2b",
  },
  {
    routePrefix: "/admin/finanzas",
    area: "finanzas",
    title: "Finanzas y vigilancia 3.500 UVT",
    purpose: "Muestra ingresos capturados netos de anulaciones/reembolsos, WAC y umbral anual UVT.",
    requiresStepUpMfa: true,
    requiredPermission: "finance:read",
    checklist: [
      "Revisa la barra de consumo UVT frente al tope preventivo (80 %) y crítico.",
      "Usa Exportar CSV cuando requieras soporte contable auditado.",
    ],
    securityTip: "La exportación CSV exige step-up MFA reciente y neutraliza fórmulas.",
    relatedGuideId: "playbook-finanzas-rfm-canales",
  },
  {
    routePrefix: "/admin/analitica-rfm",
    area: "finanzas",
    title: "Analítica RFM / LTV",
    purpose: "Segmenta clientes por recencia de captura, frecuencia pagada y valor neto en COP.",
    requiresStepUpMfa: false,
    requiredPermission: "finance:read",
    checklist: [
      "Filtra por clase RFM para detectar clientes Campeones o En riesgo.",
      "Contrasta LTV neto contra devoluciones recientes.",
    ],
    securityTip: "Los datos de contacto se entregan enmascarados desde el servidor.",
    relatedGuideId: "playbook-finanzas-rfm-canales",
  },
  {
    routePrefix: "/admin/pagos",
    area: "finanzas",
    title: "Pagos, transferencias, COD y crédito",
    purpose:
      "Confirma transferencias bancarias, concilia remesas contraentrega y gestiona saldo a favor.",
    requiresStepUpMfa: true,
    requiredPermission: "payments:read",
    checklist: [
      "Verifica referencia bancaria exacta antes de confirmar transferencias.",
      "Concilia diferencias COD antes de cerrar remesas.",
    ],
    securityTip: "Toda confirmación manual exige MFA vigente y escribe en el libro contable.",
    relatedGuideId: "playbook-finanzas-rfm-canales",
  },
  {
    routePrefix: "/admin/facturacion",
    area: "finanzas",
    title: "Facturación electrónica DIAN",
    purpose: "Supervisa emisión UBL 2.1, CUFE/CUDE, notas crédito y descarga segura de XML/PDF.",
    requiresStepUpMfa: true,
    requiredPermission: "invoices:read",
    checklist: [
      "Verifica estado del régimen fiscal antes de emitir documentos.",
      "Concilia documentos en estado UNCERTAIN antes de reintentar.",
    ],
    securityTip: "Las descargas de documentos fiscales verifican step-up MFA en cada petición.",
    relatedGuideId: "playbook-finanzas-rfm-canales",
  },
  {
    routePrefix: "/admin/comunicaciones",
    area: "finanzas",
    title: "Comunicaciones y plantillas",
    purpose:
      "Configura overrides de correo transaccional, consulta eventos Svix/Resend y supresiones.",
    requiresStepUpMfa: true,
    requiredPermission: "communications:read",
    checklist: [
      "Prueba variables permitidas antes de publicar overrides de plantilla.",
      "Respeta supresiones por rebote, queja o baja RFC 8058.",
    ],
    securityTip: "Los correos transaccionales congelan su contenido al encolarse.",
    relatedGuideId: "playbook-crm-newsletter-b2b",
  },
  {
    routePrefix: "/admin/canales",
    area: "finanzas",
    title: "Canales omnicanal (Mercado Libre MCO / Meta)",
    purpose: "Administra vinculación OAuth, ofertas, stock, pedidos externos y ledger de canal.",
    requiresStepUpMfa: true,
    requiredPermission: "integrations:read",
    checklist: [
      "Verifica alertas de reautenticación o sincronización antes de modificar precios.",
      "Evita la zona muerta de $60.000 COP al calcular ofertas automáticas.",
    ],
    securityTip: "Las mutaciones OAuth están restringidas al Anillo 1 con MFA reciente.",
    relatedGuideId: "playbook-finanzas-rfm-canales",
  },
  {
    routePrefix: "/admin/integraciones",
    area: "finanzas",
    title: "Bóveda de integraciones (AES-256-GCM)",
    purpose: "Registra y rota credenciales cifradas de pasarelas, envíos, correo, DIAN y canales.",
    requiresStepUpMfa: true,
    requiredPermission: "integrations:read",
    checklist: [
      "Aísla estrictamente credenciales LOCAL, STG y PRD.",
      "Usa rotación segura sin revocar credenciales con envíos activos pendientes.",
    ],
    securityTip: "Nunca se exponen secretos descifrados en logs, errores ni auditoría.",
    relatedGuideId: "playbook-finanzas-rfm-canales",
  },
  {
    routePrefix: "/admin/medios",
    area: "sistema",
    title: "Mediateca CMS",
    purpose:
      "Sube imágenes validadas por sharp-safe hacia Cloudflare R2 con deduplicación SHA-256.",
    requiresStepUpMfa: true,
    requiredPermission: "content:read",
    checklist: [
      "Completa el texto alternativo descriptivo para accesibilidad WCAG.",
      "No intentes archivar medios referenciados por bloques publicados o borradores.",
    ],
    securityTip: "La subida multipart valida origen, magic bytes y elimina metadatos EXIF.",
    relatedGuideId: "playbook-cms-live-edit-configuracion",
  },
  {
    routePrefix: "/admin/redirecciones",
    area: "sistema",
    title: "Redirecciones URL",
    purpose:
      "Administra redirecciones 301/302/307/308 evitando ciclos y rutas reservadas del sistema.",
    requiresStepUpMfa: true,
    requiredPermission: "content:read",
    checklist: [
      "Usa rutas relativas limpias sin saltos redundantes ni cadenas largas.",
      "Verifica que la ruta origen no pertenezca a checkout, cuenta, ayuda o /admin.",
    ],
    securityTip: "Cada cambio incrementa UrlRedirectCacheState de forma atómica.",
    relatedGuideId: "playbook-cms-live-edit-configuracion",
  },
  {
    routePrefix: "/admin/paginas/",
    area: "sistema",
    title: "Editor de página CMS",
    purpose:
      "Edita metadatos, bloques componibles con tokens y versiones programadas o publicadas.",
    requiresStepUpMfa: true,
    requiredPermission: "content:write",
    checklist: [
      "Usa tokens canónicos ({{correo}}, {{whatsapp}}, {{horario}}, {{promesa_entrega}}).",
      "Si cambias textos de privacidad o cookies, incrementa privacyPolicyVersion en Configuración.",
    ],
    securityTip:
      "Puedes activar el Modo edición en tienda para navegar visualmente sobre cada bloque.",
    relatedGuideId: "playbook-cms-live-edit-configuracion",
  },
  {
    routePrefix: "/admin/paginas",
    area: "sistema",
    title: "Páginas CMS y modo edición",
    purpose: "Crea páginas editoriales y activa el modo de edición in-place opt-in en la tienda.",
    requiresStepUpMfa: true,
    requiredPermission: "content:read",
    checklist: [
      "Activa el Modo edición en tienda para inspeccionar y saltar a bloques [data-cms-key].",
      "Incrementa privacyPolicyVersion en /admin/configuracion al actualizar avisos de privacidad.",
    ],
    securityTip: "El modo edición opt-in exige aal2 + content:write y no afecta la caché pública.",
    relatedGuideId: "playbook-cms-live-edit-configuracion",
  },
  {
    routePrefix: "/admin/configuracion",
    area: "sistema",
    title: "Configuración de tienda y Storefront vivo",
    purpose:
      "Controla régimen tributario, UVT, promesa de entrega, pagos, WhatsApp, anuncios y versión de privacidad.",
    requiresStepUpMfa: true,
    requiredPermission: "settings:read",
    checklist: [
      "Al incrementar privacyPolicyVersion, se solicita nuevo consentimiento de cookies Ley 1581.",
      "Verifica en la tienda que barra de anuncios, footer, PDP y textos legales reflejen el cambio.",
    ],
    securityTip: "Guardar configuración exige MFA reciente y dispara updateTag inmediato.",
    relatedGuideId: "playbook-cms-live-edit-configuracion",
  },
  {
    routePrefix: "/admin/usuarios",
    area: "sistema",
    title: "Usuarios y roles RBAC",
    purpose:
      "Invita operadores, administra estados y asigna roles de los 3 anillos con lock serializado.",
    requiresStepUpMfa: true,
    requiredPermission: "users:read",
    checklist: [
      "Aplica el principio de menor privilegio según las funciones reales del operador.",
      "Suspende inmediatamente cuentas inactivas o comprometidas.",
    ],
    securityTip: "El sistema garantiza al menos un SUPERADMIN activo en todo momento.",
    relatedGuideId: "playbook-gobierno-seguridad-salud",
  },
  {
    routePrefix: "/admin/seguridad",
    area: "sistema",
    title: "Seguridad de tu cuenta",
    purpose: "Consulta tu sesión MFA actual y regenera códigos de respaldo HMAC-SHA256.",
    requiresStepUpMfa: true,
    requiredPermission: "security:read_own",
    checklist: [
      "Conserva tus códigos de respaldo en un gestor seguro fuera del equipo.",
      "Renueva tu verificación TOTP cuando vayas a ejecutar mutaciones sensibles.",
    ],
    securityTip: "La recuperación siempre exige re-enrolar TOTP antes de emitir sesión admin.",
    relatedGuideId: "playbook-gobierno-seguridad-salud",
  },
  {
    routePrefix: "/admin/auditoria",
    area: "sistema",
    title: "Auditoría y seguridad",
    purpose:
      "Inspecciona registros inmutables AdminActionLog, alertas selfDealing y eventos de seguridad.",
    requiresStepUpMfa: false,
    requiredPermission: "audit:read",
    checklist: [
      "Filtra por selfDealing o tipo de acción para revisar cambios de alto impacto.",
      "Cruza requestId ante incidentes en pagos, bóveda o usuarios.",
    ],
    securityTip: "Los metadatos redactan automáticamente secretos, tokens y PII.",
    relatedGuideId: "playbook-gobierno-seguridad-salud",
  },
  {
    routePrefix: "/admin/salud",
    area: "sistema",
    title: "Salud operativa, respaldos GPG y DR",
    purpose:
      "Monitorea estado de PG17/RLS, frescura de respaldos R2 cifrados y simulacros de recuperación.",
    requiresStepUpMfa: false,
    requiredPermission: "audit:read",
    checklist: [
      "Confirma respaldo exitoso reciente (≤ 36 h) y DR mensual vigente.",
      "Verifica que no haya dead letters sin atender en el outbox.",
    ],
    securityTip: "Las capturas de salud jamás almacenan PII ni telemetría por visita.",
    relatedGuideId: "playbook-gobierno-seguridad-salud",
  },
  {
    routePrefix: "/admin/ayuda",
    area: "sistema",
    title: "Centro de ayuda y novedades",
    purpose:
      "Consulta novedades filtradas para tu rol, guías operativas y la matriz completa de 8 roles.",
    requiresStepUpMfa: false,
    requiredPermission: "dashboard:read",
    checklist: [
      "Marca como leídas las novedades de tu rol para mantener despejada tu barra lateral.",
      "Usa la pestaña Matriz RBAC para validar qué módulos puede operar cada perfil.",
    ],
    securityTip: "Cada lectura queda registrada por usuario administrativo en PostgreSQL.",
    relatedGuideId: "playbook-operacion-diaria",
  },
  {
    routePrefix: "/admin",
    area: "operacion",
    title: "Dashboard principal",
    purpose:
      "Vista ejecutiva con KPIs del negocio, insights accionables del periodo y conversión comercial en América/Bogotá.",
    requiresStepUpMfa: false,
    requiredPermission: "dashboard:read",
    checklist: [
      "Alterna entre 7, 30 y 90 días para evaluar tendencia comercial y conversión por etapa.",
      "Revisa los insights priorizados y usa ⌘K / Ctrl+K para saltar a cualquier módulo autorizado.",
    ],
    securityTip:
      "Todos los indicadores respetan tu rol RBAC y tu sesión exige MFA TOTP (aal2) activo.",
    relatedGuideId: "playbook-operacion-diaria",
  },
];

export function resolveAdminContextualHelp(pathname: string): AdminContextualHelpEntry {
  const normalized = pathname.trim() || "/admin";
  const match = adminContextualHelpByPrefix.find((entry) => {
    if (entry.routePrefix === "/admin") return normalized === "/admin" || normalized === "/admin/";
    if (entry.routePrefix.endsWith("/")) {
      return (
        normalized.startsWith(entry.routePrefix) && normalized.length > entry.routePrefix.length
      );
    }
    return normalized === entry.routePrefix || normalized.startsWith(`${entry.routePrefix}/`);
  });
  return match ?? adminContextualHelpByPrefix[adminContextualHelpByPrefix.length - 1]!;
}

export function adminRoleMatrix(): readonly AdminRoleMatrixRow[] {
  return adminRoles.map((role) => ({
    role,
    ring: adminRing(role),
    areas: {
      operacion: hasAdminPermission(role, "dashboard:read"),
      catalogo: hasAdminPermission(role, "catalog:read"),
      preciosYVenta:
        hasAdminPermission(role, "pricing:read") || hasAdminPermission(role, "sales:read"),
      pedidosYLogistica:
        hasAdminPermission(role, "orders:read") || hasAdminPermission(role, "fulfillment:read"),
      posventaYResenas:
        hasAdminPermission(role, "postsale:read") || hasAdminPermission(role, "reviews:read"),
      crmYCrecimiento:
        hasAdminPermission(role, "crm:read") || hasAdminPermission(role, "communications:read"),
      b2b: hasAdminPermission(role, "b2b:read"),
      finanzas:
        hasAdminPermission(role, "finance:read") ||
        hasAdminPermission(role, "payments:read") ||
        hasAdminPermission(role, "invoices:read"),
      contenidoYConfig:
        hasAdminPermission(role, "content:read") || hasAdminPermission(role, "settings:read"),
      canalesEIntegraciones: hasAdminPermission(role, "integrations:read"),
      usuariosYAuditoria:
        hasAdminPermission(role, "users:read") || hasAdminPermission(role, "audit:read"),
    },
    canUseStepUpMfa: true,
    permissionCount: adminPermissions.filter((perm) => hasAdminPermission(role, perm)).length,
  }));
}
