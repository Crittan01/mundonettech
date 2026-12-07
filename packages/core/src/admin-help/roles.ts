import {
  adminNavigation,
  adminPermissions,
  adminRing,
  hasAdminPermission,
  type AdminRoleValue,
} from "../rbac.js";
import type {
  AdminQuickRule,
  AdminRoleDetailRow,
  AdminRoleOnboarding,
  AdminShortcutEntry,
} from "./types.js";

export const adminRoleOnboardings: Readonly<Record<AdminRoleValue, AdminRoleOnboarding>> = {
  SUPERADMIN: {
    id: "onboarding-superadmin",
    role: "SUPERADMIN",
    ring: 1,
    title: "Día 1 · Superadministrador (Anillo 1)",
    summary:
      "Gobierno total de la plataforma: usuarios de los 3 anillos, bóveda AES-256-GCM, configuración legal, auditoría y simulacros DR.",
    mission:
      "Garantizar la continuidad, seguridad criptográfica, cumplimiento legal colombiano y menor privilegio de todo el equipo.",
    privacyScope:
      "Lectura con máscara PII server-side por defecto y facultad exclusiva de Anillo 1 para fusiones CRM y supresión Hábeas Data Ley 1581.",
    financialVisibility:
      "Acceso completo a ingresos netos, WAC, márgenes, vigilancia 3.500 UVT, conciliación de pagos y facturación DIAN.",
    escalateWhen: [
      "Ante incidentes de integridad en PG 17, backups GPG fallidos (> 36 h) o alertas críticas de webhook tardío.",
      "Cuando la vigilancia fiscal alcance el 80 % de 3.500 UVT para coordinar transición contable.",
    ],
    dontTouch: [
      "No uses la cuenta de Superadministrador para compartir sesiones ni otorgues Anillo 1 a roles operativos.",
      "No revoques una credencial de bóveda con envíos o cobros activos pendientes sin rotarla primero.",
    ],
    routineBlocks: [
      {
        id: "super-manana",
        windowLabel: "Inicio de turno",
        title: "Pulso global, salud y alertas críticas",
        items: [
          {
            label: "Revisar Dashboard ejecutivo",
            detail: "Evalúa ingresos netos, conversión e insights críticos del periodo.",
            route: "/admin",
          },
          {
            label: "Confirmar Salud y respaldos GPG",
            detail: "Valida PG 17, dead letters en cero, backup ≤ 36 h y DR mensual.",
            route: "/admin/salud",
          },
        ],
      },
      {
        id: "super-operacion",
        windowLabel: "Durante la operación",
        title: "Gobierno RBAC, bóveda y vigilancia fiscal",
        items: [
          {
            label: "Auditar cambios sensibles y auto-operaciones",
            detail: "Revisa mutaciones de usuarios, bóveda y configuración en Auditoría.",
            route: "/admin/auditoria",
          },
          {
            label: "Supervisar vigilancia 3.500 UVT e integraciones",
            detail: "Confirma salud de Wompi, Mercado Libre MCO y Meta CAPI.",
            route: "/admin/finanzas",
          },
        ],
      },
      {
        id: "super-cierre",
        windowLabel: "Cierre de jornada",
        title: "Control de equipo y novedades",
        items: [
          {
            label: "Revisar cuentas y roles activos",
            detail: "Verifica que no queden invitaciones vencidas ni cuentas sin uso.",
            route: "/admin/usuarios",
          },
          {
            label: "Auditar experiencia de capacitación por rol",
            detail: "Usa el simulador ?rol= en Ayuda para verificar qué ve cada perfil.",
            route: "/admin/ayuda",
          },
        ],
      },
    ],
    priorityModuleIds: [
      "mod-dashboard",
      "mod-salud",
      "mod-usuarios",
      "mod-integraciones",
      "mod-auditoria",
      "mod-configuracion",
    ],
    recommendedPlaybookIds: [
      "flujo-gobierno-mfa-y-recuperacion-dr",
      "flujo-apertura-y-cierre-turno",
      "flujo-finanzas-uvt-y-facturacion-dian",
    ],
    steps: [
      {
        id: "s1",
        title: "Asegura tu TOTP aal2 y códigos de respaldo",
        body: "Abre /admin/seguridad, confirma tu autenticador activo y resguarda tus códigos de recuperación fuera del navegador.",
        href: "/admin/seguridad",
        hrefLabel: "Ir a Seguridad",
        gateBadge: "MFA aal2",
      },
      {
        id: "s2",
        title: "Verifica salud PG 17, backups GPG y simulacro DR",
        body: "Confirma en /admin/salud que el respaldo cifrado en R2 tenga menos de 36 horas y que el outbox esté limpio.",
        href: "/admin/salud",
        hrefLabel: "Ir a Salud y respaldos",
      },
      {
        id: "s3",
        title: "Revisa la identidad legal y política de privacidad",
        body: "Valida régimen tributario, UVT, WhatsApp y privacyPolicyVersion en /admin/configuracion.",
        href: "/admin/configuracion",
        hrefLabel: "Ir a Configuración",
      },
      {
        id: "s4",
        title: "Audita la bóveda AES-256-GCM y los roles del equipo",
        body: "Revisa el aislamiento LOCAL/STG/PRD en /admin/integraciones y los anillos RBAC en /admin/usuarios.",
        href: "/admin/integraciones",
        hrefLabel: "Ir a Integraciones",
        gateBadge: "Anillo 1",
      },
      {
        id: "s5",
        title: "Prueba el simulador de rol para capacitar a tu equipo",
        body: "Usa el selector de rol en el encabezado de /admin/ayuda para inspeccionar la experiencia de cada perfil sin alterar tu progreso.",
        href: "/admin/ayuda?tab=referencia",
        hrefLabel: "Ver Matriz RBAC",
      },
    ],
    version: 1,
  },
  OPERATIONS_MANAGER: {
    id: "onboarding-operations-manager",
    role: "OPERATIONS_MANAGER",
    ring: 1,
    title: "Día 1 · Gerente de Operaciones (Anillo 1)",
    summary:
      "Dirección integral de la operación diaria: SLA de pedidos y posventa, canales omnicanal, equipo de Anillo 2–3 y continuidad operativa.",
    mission:
      "Mantener en verde los SLA de alistamiento, despacho, posventa, conciliación de pagos y sincronización de canales.",
    privacyScope:
      "Lectura con máscara PII server-side y permisos Anillo 1 para fusiones CRM y supresiones Ley 1581.",
    financialVisibility:
      "Acceso completo a ingresos netos, WAC, margen, vigilancia 3.500 UVT, pagos, facturación DIAN y analítica RFM.",
    escalateWhen: [
      "Si necesitas crear o modificar otro perfil de Anillo 1 (reservado a SUPERADMIN).",
      "Ante alertas críticas persistentes en respaldos GPG o desconexión de infraestructura.",
    ],
    dontTouch: [
      "No intentes asignar roles de Anillo 1; solo SUPERADMIN puede gestionarlos.",
      "No fuerces reintentos en guías o facturas en estado UNCERTAIN sin conciliar primero.",
    ],
    routineBlocks: [
      {
        id: "ops-manana",
        windowLabel: "Inicio de turno",
        title: "Control de colas y cuellos de botella",
        items: [
          {
            label: "Revisar Bandeja de hoy",
            detail: "Detecta pedidos pagados por alistar, envíos vencidos y transferencias.",
            route: "/admin/hoy",
          },
          {
            label: "Revisar Notificaciones críticas",
            detail: "Prioriza alertas de pagos tardíos, SLA PQR y sincronización MeLi.",
            route: "/admin/notificaciones",
          },
        ],
      },
      {
        id: "ops-operacion",
        windowLabel: "Durante la operación",
        title: "Seguimiento de despacho, posventa y canales",
        items: [
          {
            label: "Supervisar Logística y entregas locales",
            detail: "Asegura emisión de guías a tiempo y cero bloqueos de seriales.",
            route: "/admin/logistica",
          },
          {
            label: "Revisar Mercado Libre MCO y bóveda",
            detail: "Confirma cuentas OAuth activas y cero publicaciones en conflicto.",
            route: "/admin/canales",
          },
        ],
      },
      {
        id: "ops-cierre",
        windowLabel: "Cierre de jornada",
        title: "Auditoría y salud del sistema",
        items: [
          {
            label: "Verificar Auditoría y alertas selfDealing",
            detail: "Valida los cambios de alto impacto ejecutados durante el día.",
            route: "/admin/auditoria",
          },
          {
            label: "Confirmar Salud y respaldos",
            detail: "Verifica frescura de backup y cero dead letters.",
            route: "/admin/salud",
          },
        ],
      },
    ],
    priorityModuleIds: [
      "mod-hoy",
      "mod-pedidos",
      "mod-logistica",
      "mod-canales",
      "mod-finanzas",
      "mod-usuarios",
    ],
    recommendedPlaybookIds: [
      "flujo-apertura-y-cierre-turno",
      "flujo-pedido-pago-y-despacho-serial",
      "flujo-gobierno-mfa-y-recuperacion-dr",
    ],
    steps: [
      {
        id: "o1",
        title: "Protege tu cuenta con MFA aal2 y códigos de respaldo",
        body: "Guarda tus códigos de recuperación desde /admin/seguridad antes de operar cambios sensibles.",
        href: "/admin/seguridad",
        hrefLabel: "Ir a Seguridad",
        gateBadge: "MFA aal2",
      },
      {
        id: "o2",
        title: "Domina la Bandeja de hoy y las alertas por severidad",
        body: "Usa /admin/hoy y /admin/notificaciones como centro de mando diario para pedidos, pagos y SLA.",
        href: "/admin/hoy",
        hrefLabel: "Ir a Bandeja de hoy",
      },
      {
        id: "o3",
        title: "Supervisa Logística y Mercado Libre MCO",
        body: "Revisa zonas de entrega propia en /admin/logistica y salud OAuth en /admin/canales.",
        href: "/admin/logistica",
        hrefLabel: "Ir a Logística",
      },
      {
        id: "o4",
        title: "Gestiona roles de Anillo 2 y Anillo 3",
        body: "En /admin/usuarios puedes invitar y administrar perfiles operativos aplicando menor privilegio.",
        href: "/admin/usuarios",
        hrefLabel: "Ir a Usuarios",
        gateBadge: "Anillo 1",
      },
      {
        id: "o5",
        title: "Verifica Auditoría y Salud antes de cerrar turno",
        body: "Consulta /admin/auditoria y /admin/salud para confirmar respaldos GPG vigentes.",
        href: "/admin/salud",
        hrefLabel: "Ir a Salud y respaldos",
      },
    ],
    version: 1,
  },
  STORE_MANAGER: {
    id: "onboarding-store-manager",
    role: "STORE_MANAGER",
    ring: 2,
    title: "Día 1 · Gerente de Tienda (Anillo 2)",
    summary:
      "Operación comercial completa: catálogo, promociones, CRM/B2B, posventa, contenido CMS y configuración viva del storefront.",
    mission:
      "Maximizar la conversión manteniendo catálogo preciso, promociones rentables, contenido vivo y excelente atención posventa.",
    privacyScope:
      "Lectura y escritura CRM/posventa con máscara PII server-side; sin permisos de fusión o supresión Hábeas Data (Anillo 1).",
    financialVisibility:
      "Consulta de pedidos, pagos en lectura y facturación en lectura; costos WAC visibles en catálogo; sin reportes financieros globales ni exportación CSV.",
    escalateWhen: [
      "Para confirmar transferencias bancarias, conciliar COD o emitir notas crédito DIAN (Analista Financiero / Anillo 1).",
      "Para fusionar duplicados CRM, ejecutar supresión Ley 1581 o gestionar usuarios y bóveda (Anillo 1).",
    ],
    dontTouch: [
      "No cambies el régimen tributario ni el valor UVT en Configuración sin instrucción de Finanzas/Anillo 1.",
      "No modifiques la composición de paquetes presentes en carritos activos.",
    ],
    routineBlocks: [
      {
        id: "store-manana",
        windowLabel: "Inicio de turno",
        title: "Conversión, inventario y pedidos",
        items: [
          {
            label: "Revisar Dashboard y conversión",
            detail: "Evalúa vista de producto a carrito y pedidos pagados del periodo.",
            route: "/admin",
          },
          {
            label: "Revisar alertas de Inventario",
            detail: "Detecta productos estrella sin stock o con colchón ajustado.",
            route: "/admin/inventario",
          },
        ],
      },
      {
        id: "store-operacion",
        windowLabel: "Durante la operación",
        title: "Promociones, B2B y contenido vivo",
        items: [
          {
            label: "Gestionar cupones, mayoristas y paquetes",
            detail: "Ajusta campañas comerciales respetando márgenes y vigencias Bogotá.",
            route: "/admin/cupones",
          },
          {
            label: "Avanzar oportunidades B2B y reseñas",
            detail: "Emite propuestas selladas en /admin/b2b y destaca reseñas verificadas.",
            route: "/admin/b2b",
          },
        ],
      },
      {
        id: "store-cierre",
        windowLabel: "Cierre de jornada",
        title: "Servicio al cliente y storefront",
        items: [
          {
            label: "Verificar SLA en Soporte y Retractos",
            detail: "Asegura cero PQR o devoluciones estancadas al cierre.",
            route: "/admin/soporte",
          },
          {
            label: "Validar barra de anuncios y páginas CMS",
            detail: "Confirma que las campañas activas del storefront sigan vigentes.",
            route: "/admin/paginas",
          },
        ],
      },
    ],
    priorityModuleIds: [
      "mod-dashboard",
      "mod-catalogo",
      "mod-cupones",
      "mod-b2b",
      "mod-paginas",
      "mod-configuracion",
    ],
    recommendedPlaybookIds: [
      "flujo-catalogo-y-stock-wac",
      "flujo-promociones-y-venta-asistida",
      "flujo-cms-live-edit-y-privacidad",
    ],
    steps: [
      {
        id: "sm1",
        title: "Resguarda tus códigos de recuperación MFA",
        body: "Configura y guarda tus códigos en /admin/seguridad para no perder acceso al panel.",
        href: "/admin/seguridad",
        hrefLabel: "Ir a Seguridad",
        gateBadge: "MFA aal2",
      },
      {
        id: "sm2",
        title: "Domina Catálogo, Inventario y Categorías",
        body: "Verifica fichas de producto, visibilidad En tienda y existencias por bodega.",
        href: "/admin/catalogo",
        hrefLabel: "Ir a Productos",
      },
      {
        id: "sm3",
        title: "Controla Cupones, Escalas mayoristas y Paquetes",
        body: "Aprende las rutas planas de Promociones y la precedencia mayorista sin errores de redondeo.",
        href: "/admin/cupones",
        hrefLabel: "Ir a Cupones",
      },
      {
        id: "sm4",
        title: "Opera Contenido CMS y Configuración viva",
        body: "Prueba el Modo edición en tienda desde /admin/paginas y revisa tokens vivos en /admin/configuracion.",
        href: "/admin/paginas",
        hrefLabel: "Ir a Páginas CMS",
      },
      {
        id: "sm5",
        title: "Supervisa Servicio al cliente y Canal B2B",
        body: "Revisa colas de /admin/soporte, /admin/retractos y propuestas activas en /admin/b2b.",
        href: "/admin/b2b",
        hrefLabel: "Ir a Canal B2B",
      },
    ],
    version: 1,
  },
  INVENTORY_BUYER: {
    id: "onboarding-inventory-buyer",
    role: "INVENTORY_BUYER",
    ring: 2,
    title: "Día 1 · Comprador e Inventario (Anillo 2)",
    summary:
      "Responsable de productos, variantes, categorías/marcas, existencias físicas, colchón de seguridad y costo promedio WAC.",
    mission:
      "Mantener el catálogo abastecido, con datos técnicos/GTIN impecables y costos WAC exactos para proteger la rentabilidad.",
    privacyScope:
      "Sin acceso a CRM, datos de clientes ni comunicaciones; lectura acotada de pedidos y posventa para planeación de reposición.",
    financialVisibility:
      "Acceso a costos de compra WAC y precios/escalas en lectura; sin acceso a finanzas globales, pagos ni facturación.",
    escalateWhen: [
      "Cuando debas publicar cupones o modificar tarifas mayoristas (Gerente de Tienda / Operaciones).",
      "Si una discrepancia de stock involucra seriales ya despachados (Logística / Operaciones).",
    ],
    dontTouch: [
      "No archives productos o bodegas con existencias o pedidos activos.",
      "No inventes códigos GTIN/EAN; usa siempre los códigos reales del fabricante.",
    ],
    routineBlocks: [
      {
        id: "buy-manana",
        windowLabel: "Inicio de turno",
        title: "Alertas de quiebre y reposición",
        items: [
          {
            label: "Revisar alertas de Inventario",
            detail: "Identifica SKUs con stock disponible bajo o agotado por bodega.",
            route: "/admin/inventario",
          },
          {
            label: "Revisar Notificaciones de stock",
            detail: "Atiende avisos de reposición o quiebres de catálogo.",
            route: "/admin/notificaciones",
          },
        ],
      },
      {
        id: "buy-operacion",
        windowLabel: "Durante la operación",
        title: "Alta de catálogo, compras y WAC",
        items: [
          {
            label: "Gestionar Productos y compras",
            detail: "Crea referencias nuevas, sube imágenes R2 y recepciona compras WAC.",
            route: "/admin/catalogo",
          },
          {
            label: "Mantener Categorías y marcas",
            detail: "Organiza la taxonomía antes de lanzar nuevas líneas.",
            route: "/admin/categorias",
          },
        ],
      },
      {
        id: "buy-cierre",
        windowLabel: "Cierre de jornada",
        title: "Cruce con demanda y garantías",
        items: [
          {
            label: "Revisar Pedidos y devoluciones (lectura)",
            detail: "Identifica SKUs con alta rotación o recurrencia de garantías.",
            route: "/admin/garantias",
          },
        ],
      },
    ],
    priorityModuleIds: [
      "mod-inventario",
      "mod-catalogo",
      "mod-categorias",
      "mod-mayorista",
      "mod-pedidos",
    ],
    recommendedPlaybookIds: ["flujo-catalogo-y-stock-wac", "flujo-apertura-y-cierre-turno"],
    steps: [
      {
        id: "ib1",
        title: "Activa tus códigos de respaldo MFA",
        body: "Confirma tu autenticador aal2 y guarda códigos de recuperación en /admin/seguridad.",
        href: "/admin/seguridad",
        hrefLabel: "Ir a Seguridad",
        gateBadge: "MFA aal2",
      },
      {
        id: "ib2",
        title: "Audita existencias, comprometidos y colchón",
        body: "En /admin/inventario verifica cómo se calcula el disponible real y qué variantes están bloqueadas por Serial/IMEI.",
        href: "/admin/inventario",
        hrefLabel: "Ir a Inventario",
      },
      {
        id: "ib3",
        title: "Domina fichas de producto y recepción WAC",
        body: "Explora /admin/catalogo para crear variantes con GTIN/EAN válidos, dimensiones reales y costo WAC.",
        href: "/admin/catalogo",
        hrefLabel: "Ir a Productos",
      },
      {
        id: "ib4",
        title: "Organiza Categorías y marcas sin romper SEO",
        body: "Revisa la taxonomía en /admin/categorias antes de incorporar marcas nuevas.",
        href: "/admin/categorias",
        hrefLabel: "Ir a Categorías y marcas",
      },
    ],
    version: 1,
  },
  FINANCE_ANALYST: {
    id: "onboarding-finance-analyst",
    role: "FINANCE_ANALYST",
    ring: 2,
    title: "Día 1 · Analista Financiero (Anillo 2)",
    summary:
      "Conciliación de pagos y COD, ingresos netos, vigilancia 3.500 UVT, facturación electrónica DIAN, analítica RFM/LTV y auditoría.",
    mission:
      "Asegurar exactitud contable al centavo en COP, cumplimiento fiscal DIAN/UVT y conciliación limpia de todos los recaudos.",
    privacyScope:
      "Acceso enmascarado a CRM/pedidos para soporte contable; sin escritura sobre identidades CRM ni catálogo.",
    financialVisibility:
      "Visibilidad financiera completa: ingresos netos, WAC, márgenes, 3.500 UVT, pagos/COD, DIAN, RFM/LTV y exportación CSV.",
    escalateWhen: [
      "Cuando el consumo anual supere el 80 % de 3.500 UVT o se requiera cambiar régimen tributario en Configuración.",
      "Ante webhooks tardíos repetitivos o errores de bóveda/credenciales (Anillo 1).",
    ],
    dontTouch: [
      "Nunca confirmes una transferencia bancaria sin verificar el abono efectivo en el extracto.",
      "No reemitas documentos DIAN en estado UNCERTAIN sin conciliar primero.",
    ],
    routineBlocks: [
      {
        id: "fin-manana",
        windowLabel: "Inicio de turno",
        title: "Transferencias, pagos tardíos y COD",
        items: [
          {
            label: "Confirmar transferencias y conciliar COD",
            detail: "Revisa /admin/pagos para destrabar pedidos listos para despacho.",
            route: "/admin/pagos",
          },
          {
            label: "Revisar Bandeja de hoy",
            detail: "Verifica reembolsos pendientes y alertas financieras del turno.",
            route: "/admin/hoy",
          },
        ],
      },
      {
        id: "fin-operacion",
        windowLabel: "Durante la operación",
        title: "DIAN, vigilancia UVT y canales",
        items: [
          {
            label: "Supervisar Facturación electrónica DIAN",
            detail: "Concilia documentos inciertos y valida notas crédito de devoluciones.",
            route: "/admin/facturacion",
          },
          {
            label: "Monitorear Resumen financiero y 3.500 UVT",
            detail: "Revisa ingresos netos, margen WAC y umbral fiscal diario.",
            route: "/admin/finanzas",
          },
        ],
      },
      {
        id: "fin-cierre",
        windowLabel: "Cierre de jornada",
        title: "RFM/LTV y control de auditoría",
        items: [
          {
            label: "Revisar Analítica RFM y Auditoría",
            detail: "Contrasta LTV neto y revisa eventos sensibles en /admin/auditoria.",
            route: "/admin/analitica-rfm",
          },
        ],
      },
    ],
    priorityModuleIds: [
      "mod-pagos",
      "mod-finanzas",
      "mod-facturacion",
      "mod-analitica-rfm",
      "mod-auditoria",
      "mod-salud",
    ],
    recommendedPlaybookIds: [
      "flujo-finanzas-uvt-y-facturacion-dian",
      "flujo-apertura-y-cierre-turno",
      "flujo-gobierno-mfa-y-recuperacion-dr",
    ],
    steps: [
      {
        id: "fa1",
        title: "Custodia tu MFA aal2 y códigos de respaldo",
        body: "Las descargas CSV/XML y confirmaciones de pago exigen step-up MFA reciente (≤ 10 min).",
        href: "/admin/seguridad",
        hrefLabel: "Ir a Seguridad",
        gateBadge: "Step-up MFA",
      },
      {
        id: "fa2",
        title: "Domina el flujo de Pagos, transferencias y COD",
        body: "Aprende en /admin/pagos cómo confirmar transferencias con referencia bancaria y conciliar remesas COD.",
        href: "/admin/pagos",
        hrefLabel: "Ir a Pagos y COD",
      },
      {
        id: "fa3",
        title: "Vigila el umbral 3.500 UVT y márgenes netos",
        body: "Revisa en /admin/finanzas cómo se descuentan anulaciones y reembolsos ejecutados en BigInt COP.",
        href: "/admin/finanzas",
        hrefLabel: "Ir a Resumen y UVT",
      },
      {
        id: "fa4",
        title: "Controla Facturación DIAN y notas crédito",
        body: "Verifica conciliación de estados UNCERTAIN y descarga segura en /admin/facturacion.",
        href: "/admin/facturacion",
        hrefLabel: "Ir a Facturación DIAN",
      },
      {
        id: "fa5",
        title: "Apóyate en Auditoría y Salud para control interno",
        body: "Puedes consultar /admin/auditoria y /admin/salud para trazabilidad y continuidad.",
        href: "/admin/auditoria",
        hrefLabel: "Ir a Auditoría",
      },
    ],
    version: 1,
  },
  FULFILLMENT: {
    id: "onboarding-fulfillment",
    role: "FULFILLMENT",
    ring: 3,
    title: "Día 1 · Logística y Despacho (Anillo 3)",
    summary:
      "Alistamiento de pedidos pagados, empaque multi-bulto, asignación exacta de Serial/IMEI y emisión idempotente de guías.",
    mission:
      "Cumplir el 100 % de la promesa de entrega con empaque exacto, seriales sin error y cero guías duplicadas.",
    privacyScope:
      "Acceso estrictamente operativo al destinatario y dirección de despacho; sin acceso a CRM, marketing ni finanzas.",
    financialVisibility: "Sin acceso a costos WAC, márgenes, reportes financieros ni facturación.",
    escalateWhen: [
      "Si un pedido aparece sin pago confirmado (PENDING) o con pago tardío (Finanzas / Soporte).",
      "Si una guía queda en timeout UNCERTAIN y no concilia tras revisar el proveedor (Operaciones).",
      "Si un equipo físico tiene serial dañado o faltante en bodega (Inventario / Operaciones).",
    ],
    dontTouch: [
      "Nunca despaches un pedido cuyo estado financiero no esté PAID (o COD autorizado).",
      "Nunca reemitas una segunda guía sin conciliar primero una guía en estado UNCERTAIN.",
    ],
    routineBlocks: [
      {
        id: "ful-manana",
        windowLabel: "Inicio de turno",
        title: "Priorizar pedidos listos y envíos vencidos",
        items: [
          {
            label: "Abrir Bandeja de hoy",
            detail: "Revisa pedidos pagados por alistar y envíos fuera de promesa.",
            route: "/admin/hoy",
          },
          {
            label: "Revisar Notificaciones operativas",
            detail: "Confirma alertas de devoluciones entrantes o despachos urgentes.",
            route: "/admin/notificaciones",
          },
        ],
      },
      {
        id: "ful-operacion",
        windowLabel: "Durante la operación",
        title: "Alistamiento, seriales y guías",
        items: [
          {
            label: "Operar Logística y envíos",
            detail: "Empaca multi-bulto, asigna Serial/IMEI y emite guías con MFA.",
            route: "/admin/logistica",
          },
          {
            label: "Consultar fichas de Pedidos",
            detail: "Verifica notas de entrega, modalidad y bultos en /admin/pedidos.",
            route: "/admin/pedidos",
          },
        ],
      },
      {
        id: "ful-cierre",
        windowLabel: "Cierre de jornada",
        title: "Confirmar recepciones de devolución",
        items: [
          {
            label: "Consultar Retractos y Garantías (lectura)",
            detail: "Coordina con Soporte los paquetes físicos devueltos en bodega.",
            route: "/admin/retractos",
          },
        ],
      },
    ],
    priorityModuleIds: [
      "mod-hoy",
      "mod-logistica",
      "mod-pedidos",
      "mod-retractos",
      "mod-garantias",
    ],
    recommendedPlaybookIds: [
      "flujo-pedido-pago-y-despacho-serial",
      "flujo-apertura-y-cierre-turno",
    ],
    steps: [
      {
        id: "fu1",
        title: "Asegura tu autenticador TOTP aal2",
        body: "Confirma tu MFA en /admin/seguridad; cada emisión de guía o asignación de serial exige verificación reciente.",
        href: "/admin/seguridad",
        hrefLabel: "Ir a Seguridad",
        gateBadge: "MFA aal2",
      },
      {
        id: "fu2",
        title: "Inicia siempre desde la Bandeja de hoy",
        body: "En /admin/hoy verás primero los pedidos pagados por alistar y los envíos en riesgo de retraso.",
        href: "/admin/hoy",
        hrefLabel: "Ir a Bandeja de hoy",
      },
      {
        id: "fu3",
        title: "Domina empaque multi-bulto y asignación de Serial/IMEI",
        body: "En /admin/logistica asigna cada serial desde la bodega exacta antes de marcar SHIPPED.",
        href: "/admin/logistica",
        hrefLabel: "Ir a Logística y envíos",
        gateBadge: "Serial inmutable",
      },
      {
        id: "fu4",
        title: "Consulta Retractos y Garantías para devoluciones físicas",
        body: "Tienes acceso en lectura a /admin/retractos y /admin/garantias para coordinar entregas de bodega con Soporte.",
        href: "/admin/retractos",
        hrefLabel: "Ir a Retractos",
      },
    ],
    version: 1,
  },
  CUSTOMER_SUPPORT: {
    id: "onboarding-customer-support",
    role: "CUSTOMER_SUPPORT",
    ring: 3,
    title: "Día 1 · Soporte al Cliente (Anillo 3)",
    summary:
      "Atención PQR con SLA Colombia, retractos Ley 1480, garantías por serial, moderación de reseñas, CRM 360 y venta asistida.",
    mission:
      "Resolver cada caso con empatía en tuteo claro, cumpliendo los plazos legales colombianos y protegiendo los datos personales del cliente.",
    privacyScope:
      "Lectura y registro operativo en CRM/posventa con máscara PII server-side; sin permisos para fusionar ni suprimir identidades (Anillo 1).",
    financialVisibility:
      "Consulta de estado de pagos y facturas en lectura para informar al cliente; sin confirmación de transferencias ni reportes financieros.",
    escalateWhen: [
      "Si un cliente solicita supresión de datos Ley 1581 o detectas contactos duplicados (Anillo 1).",
      "Si un pago manual sigue pendiente o existe discrepancia COD/factura (Finanzas).",
      "Si una devolución requiere validar llegada física de serial en bodega (Logística).",
    ],
    dontTouch: [
      "Nunca cierres una PQR sin enviar una respuesta clara al cliente.",
      "Nunca apruebes una garantía serializada sin confirmar recepción física del equipo.",
    ],
    routineBlocks: [
      {
        id: "sup-manana",
        windowLabel: "Inicio de turno",
        title: "Priorizar SLA vencidos y alertas",
        items: [
          {
            label: "Atender cola de Soporte y PQR",
            detail: "Responde primero tickets con SLA vencido o por vencer (10/15 días hábiles).",
            route: "/admin/soporte",
          },
          {
            label: "Revisar Retractos y Garantías",
            detail: "Avanza solicitudes Ley 1480 y garantías verificadas con bodega.",
            route: "/admin/retractos",
          },
        ],
      },
      {
        id: "sup-operacion",
        windowLabel: "Durante la operación",
        title: "Acompañamiento de ventas y CRM",
        items: [
          {
            label: "Cerrar compras por Venta asistida",
            detail: "Arma carritos asistidos y entrega enlaces únicos /pagar/[token].",
            route: "/admin/venta-asistida",
          },
          {
            label: "Documentar seguimiento en CRM 360",
            detail: "Registra tareas y verifica consentimientos o bajas de boletín.",
            route: "/admin/crm",
          },
        ],
      },
      {
        id: "sup-cierre",
        windowLabel: "Cierre de jornada",
        title: "Reseñas y verificación de bandeja",
        items: [
          {
            label: "Moderar Reseñas pendientes",
            detail: "Publica opiniones de compras entregadas y marca destacadas.",
            route: "/admin/resenas",
          },
          {
            label: "Despejar Notificaciones atendidas",
            detail: "Marca como leídas las alertas de posventa ya gestionadas.",
            route: "/admin/notificaciones",
          },
        ],
      },
    ],
    priorityModuleIds: [
      "mod-soporte",
      "mod-retractos",
      "mod-garantias",
      "mod-resenas",
      "mod-venta-asistida",
      "mod-crm",
    ],
    recommendedPlaybookIds: [
      "flujo-retracto-garantia-y-pqr",
      "flujo-promociones-y-venta-asistida",
      "flujo-crm-fidelizacion-y-recuperacion",
    ],
    steps: [
      {
        id: "cs1",
        title: "Resguarda tus códigos de recuperación MFA",
        body: "Todas las transiciones de retracto, garantía, PQR y reseñas exigen MFA vigente (≤ 10 min).",
        href: "/admin/seguridad",
        hrefLabel: "Ir a Seguridad",
        gateBadge: "Step-up MFA",
      },
      {
        id: "cs2",
        title: "Domina la cola de Soporte y PQR con SLA Colombia",
        body: "En /admin/soporte prioriza por vencimiento legal (10 días consultas, 15 días reclamos).",
        href: "/admin/soporte",
        hrefLabel: "Ir a Soporte y PQR",
        gateBadge: "SLA CO",
      },
      {
        id: "cs3",
        title: "Gestiona Retractos Ley 1480 y Garantías serializadas",
        body: "Revisa /admin/retractos (reembolso atómico) y /admin/garantias (validación Serial/IMEI).",
        href: "/admin/retractos",
        hrefLabel: "Ir a Retractos y cambios",
      },
      {
        id: "cs4",
        title: "Modera Reseñas verificadas y apoya cierres",
        body: "Publica opiniones auténticas en /admin/resenas y genera enlaces únicos en /admin/venta-asistida.",
        href: "/admin/venta-asistida",
        hrefLabel: "Ir a Venta asistida",
      },
      {
        id: "cs5",
        title: "Usa CRM 360 y Suscriptores respetando Ley 1581",
        body: "Consulta historial en /admin/crm y tramita bajas de boletín en /admin/newsletter.",
        href: "/admin/crm",
        hrefLabel: "Ir a CRM 360",
      },
    ],
    version: 1,
  },
  CMS_EDITOR: {
    id: "onboarding-cms-editor",
    role: "CMS_EDITOR",
    ring: 3,
    title: "Día 1 · Editor CMS (Anillo 3)",
    summary:
      "Páginas editoriales con tokens vivos, Modo edición en tienda, Mediateca R2, Redirecciones SEO y moderación de reseñas.",
    mission:
      "Mantener el storefront impecable, accesible (WCAG 2.1 AA), optimizado para SEO y siempre sincronizado con tokens canónicos.",
    privacyScope:
      "Sin acceso a CRM, pedidos, clientes ni PII; enfocado 100 % en contenido público y reseñas verificadas.",
    financialVisibility:
      "Sin acceso a costos WAC, precios mayoristas, pagos ni finanzas; lectura básica de catálogo para curar grillas de producto.",
    escalateWhen: [
      "Si actualizas textos de privacidad o cookies y se necesita incrementar privacyPolicyVersion en /admin/configuracion (Gerencia de Tienda / Anillo 1).",
      "Si un producto que quieres destacar aparece Sin stock o Borrador (Catálogo / Inventario).",
    ],
    dontTouch: [
      "No escribas números de WhatsApp o correos fijos en bloques; usa tokens {{whatsapp}} y {{correo}}.",
      "No crees redirecciones sobre rutas reservadas (/admin, /checkout, /mi-cuenta, /legal).",
    ],
    routineBlocks: [
      {
        id: "cms-manana",
        windowLabel: "Inicio de turno",
        title: "Revisar páginas programadas y reseñas",
        items: [
          {
            label: "Revisar Páginas CMS activas y borradores",
            detail: "Verifica publicaciones programadas y campañas vigentes en /admin/paginas.",
            route: "/admin/paginas",
          },
          {
            label: "Moderar Reseñas para portada",
            detail: "Publica reseñas verificadas y elige destacadas en /admin/resenas.",
            route: "/admin/resenas",
          },
        ],
      },
      {
        id: "cms-operacion",
        windowLabel: "Durante la operación",
        title: "Mediateca R2, bloques y Modo edición",
        items: [
          {
            label: "Subir activos optimizados en Mediateca",
            detail: "Carga imágenes con alt text descriptivo en /admin/medios.",
            route: "/admin/medios",
          },
          {
            label: "Validar visualmente con Modo edición en tienda",
            detail: "Activa el modo opt-in desde /admin/paginas para saltar directo a cada bloque.",
            route: "/admin/paginas",
          },
        ],
      },
      {
        id: "cms-cierre",
        windowLabel: "Cierre de jornada",
        title: "Higiene SEO y redirecciones",
        items: [
          {
            label: "Auditar Redirecciones SEO",
            detail: "Verifica que no queden campañas vencidas sin destino limpio.",
            route: "/admin/redirecciones",
          },
        ],
      },
    ],
    priorityModuleIds: [
      "mod-paginas",
      "mod-medios",
      "mod-redirecciones",
      "mod-resenas",
      "mod-catalogo",
    ],
    recommendedPlaybookIds: ["flujo-cms-live-edit-y-privacidad", "flujo-apertura-y-cierre-turno"],
    steps: [
      {
        id: "ce1",
        title: "Asegura tu MFA aal2 y códigos de respaldo",
        body: "Publicar páginas, subir medios y activar Modo edición requieren sesión aal2 activa.",
        href: "/admin/seguridad",
        hrefLabel: "Ir a Seguridad",
        gateBadge: "MFA aal2",
      },
      {
        id: "ce2",
        title: "Domina Páginas CMS y tokens vivos",
        body: "Explora /admin/paginas y utiliza el asistente de tokens para mantener datos vivos sin duplicar textos.",
        href: "/admin/paginas",
        hrefLabel: "Ir a Páginas CMS",
      },
      {
        id: "ce3",
        title: "Sube imágenes limpias y accesibles en Mediateca R2",
        body: "Carga activos con texto alternativo descriptivo en /admin/medios antes de enlazarlos.",
        href: "/admin/medios",
        hrefLabel: "Ir a Mediateca",
      },
      {
        id: "ce4",
        title: "Cuida el SEO con Redirecciones limpias y Reseñas",
        body: "Crea reglas 301/308 en /admin/redirecciones al renombrar slugs y modera opiniones en /admin/resenas.",
        href: "/admin/redirecciones",
        hrefLabel: "Ir a Redirecciones SEO",
      },
    ],
    version: 1,
  },
};

export const adminQuickRules: readonly AdminQuickRule[] = [
  {
    id: "regla-mfa-step-up",
    category: "Seguridad y MFA",
    label: "Vigencia step-up MFA",
    value: "≤ 10 minutos",
    detail:
      "Toda mutación administrativa sensible o descarga fiscal exige código TOTP verificado en los últimos 10 minutos.",
    route: "/admin/seguridad",
    requiredPermission: null,
  },
  {
    id: "regla-sesion-timeout",
    category: "Seguridad y MFA",
    label: "Expiración de sesión admin",
    value: "30 min inact. / 12 h abs.",
    detail:
      "La sesión administrativa cierra automáticamente tras 30 minutos sin actividad o al cumplir 12 horas absolutas.",
    route: "/admin/seguridad",
    requiredPermission: null,
  },
  {
    id: "regla-retracto-1480",
    category: "Legal y posventa",
    label: "Ventana de retracto (Ley 1480)",
    value: "5 días hábiles CO",
    detail:
      "Calculada desde la entrega efectiva excluyendo sábados, domingos y los 18 festivos oficiales de Colombia.",
    route: "/admin/retractos",
    requiredPermission: "postsale:read",
  },
  {
    id: "regla-sla-pqr",
    category: "Legal y posventa",
    label: "SLA legal de PQR",
    value: "10 d consultas / 15 d reclamos",
    detail:
      "Días hábiles colombianos contados desde la radicación del ticket; los casos vencidos generan alerta crítica.",
    route: "/admin/soporte",
    requiredPermission: "postsale:read",
  },
  {
    id: "regla-privacidad-1581",
    category: "Legal y posventa",
    label: "Re-consentimiento Ley 1581",
    value: "privacyPolicyVersion",
    detail:
      "Al actualizar textos legales o de cookies, incrementa la versión semántica en Configuración para solicitar nueva aceptación.",
    route: "/admin/configuracion",
    requiredPermission: "settings:read",
  },
  {
    id: "regla-bigint-cop",
    category: "Catálogo y operación",
    label: "Exactitud monetaria COP",
    value: "Enteros exactos (BigInt)",
    detail:
      "Todos los precios, escalas, cupones, reembolsos y costos WAC se operan en centavos COP enteros sin decimales flotantes.",
    route: "/admin/catalogo",
    requiredPermission: "catalog:read",
  },
  {
    id: "regla-serial-inmutable",
    category: "Catálogo y operación",
    label: "Trazabilidad Serial/IMEI",
    value: "Inmutable al marcar SHIPPED",
    detail:
      "Cada unidad serializada se asigna a bodega y envío antes del despacho; las variantes serializadas bloquean ajustes libres de stock.",
    route: "/admin/logistica",
    requiredPermission: "fulfillment:read",
  },
  {
    id: "regla-meli-zona-muerta",
    category: "Catálogo y operación",
    label: "Zona muerta Mercado Libre MCO",
    value: "$60.000 COP",
    detail:
      "Evita fijar precios en la banda donde el envío obligatorio reduce el neto percibido frente a un valor inferior.",
    route: "/admin/canales",
    requiredPermission: "integrations:read",
  },
  {
    id: "regla-uvt-3500",
    category: "Finanzas y DIAN",
    label: "Vigilancia NO_RESPONSABLE_IVA",
    value: "3.500 UVT anuales",
    detail:
      "Alerta preventiva al 80 % y crítica al 100 % calculada sobre ingresos reales descontando anulaciones y reembolsos ejecutados.",
    route: "/admin/finanzas",
    requiredPermission: "finance:read",
  },
  {
    id: "regla-dian-uncertain",
    category: "Finanzas y DIAN",
    label: "Documentos fiscales UNCERTAIN",
    value: "Conciliar antes de reemitir",
    detail:
      "Ante un timeout del proveedor tecnológico, ejecuta conciliación primero para jamás duplicar numeración DIAN.",
    route: "/admin/facturacion",
    requiredPermission: "invoices:read",
  },
];

export const adminKeyboardShortcuts: readonly AdminShortcutEntry[] = [
  {
    keys: ["⌘K", "Ctrl+K"],
    label: "Paleta rápida de módulos",
    description:
      "Salta al instante a cualquiera de tus módulos autorizados filtrando por nombre o palabra clave.",
  },
  {
    keys: ["?"],
    label: "Ayuda contextual de pantalla",
    description:
      "Abre o cierra el panel lateral con la guía de la pantalla actual (inactivo mientras escribes en un campo).",
  },
  {
    keys: ["Esc"],
    label: "Cerrar paneles y modales",
    description:
      "Cierra la paleta rápida, el panel de ayuda contextual, diálogos de confirmación o el menú móvil.",
  },
  {
    keys: ["←", "→", "Home", "End"],
    label: "Navegar pestañas por teclado",
    description:
      "Mueve el foco entre pestañas de módulos, formularios y secciones del Centro de ayuda.",
  },
];

const roleDetailDescriptions: Readonly<
  Record<
    AdminRoleValue,
    {
      readonly primaryScope: string;
      readonly piiAccess: string;
      readonly financialVisibility: string;
      readonly escalatesTo: string;
    }
  >
> = {
  SUPERADMIN: {
    primaryScope: "Gobierno integral, 3 anillos RBAC, bóveda AES-256-GCM, legal, finanzas y DR",
    piiAccess: "Enmascarado por defecto + fusión CRM y supresión Ley 1581",
    financialVisibility: "Completa (ingresos netos, WAC, UVT, pagos, DIAN, CSV)",
    escalatesTo: "Aprobación humana para promoción develop → production",
  },
  OPERATIONS_MANAGER: {
    primaryScope: "Dirección operativa integral, SLA, canales, bóveda y usuarios Anillo 2–3",
    piiAccess: "Enmascarado por defecto + fusión CRM y supresión Ley 1581",
    financialVisibility: "Completa (ingresos netos, WAC, UVT, pagos, DIAN, CSV)",
    escalatesTo: "SUPERADMIN para asignar o suspender roles de Anillo 1",
  },
  STORE_MANAGER: {
    primaryScope:
      "Catálogo, promociones, ventas, B2B, posventa, CRM, contenido CMS y configuración",
    piiAccess: "Enmascarado server-side (sin fusión ni supresión Ley 1581)",
    financialVisibility: "Costos WAC en catálogo; pagos y DIAN en lectura",
    escalatesTo: "Finanzas (pagos/DIAN) y Anillo 1 (usuarios, bóveda, Hábeas Data)",
  },
  INVENTORY_BUYER: {
    primaryScope: "Productos, variantes, categorías/marcas, inventario, compras y costo WAC",
    piiAccess: "Sin acceso a CRM ni marketing; pedidos/posventa en lectura",
    financialVisibility: "Costos WAC y promociones en lectura; sin caja ni DIAN",
    escalatesTo: "Gerente de Tienda (promociones) y Logística (seriales despachados)",
  },
  FINANCE_ANALYST: {
    primaryScope: "Pagos/COD, finanzas netas, vigilancia 3.500 UVT, DIAN, RFM/LTV y auditoría",
    piiAccess: "Enmascarado en lectura CRM/pedidos (sin edición comercial)",
    financialVisibility: "Completa (caja, COD, WAC, UVT, DIAN, RFM y CSV)",
    escalatesTo: "Anillo 1 para cambios de régimen fiscal, bóveda o usuarios",
  },
  FULFILLMENT: {
    primaryScope: "Alistamiento, empaque multi-bulto, asignación Serial/IMEI y guías de envío",
    piiAccess: "Solo datos operativos de despacho; sin CRM ni marketing",
    financialVisibility: "Sin acceso a costos, márgenes, pagos ni facturación",
    escalatesTo: "Finanzas (pagos pendientes) y Operaciones (guías UNCERTAIN)",
  },
  CUSTOMER_SUPPORT: {
    primaryScope:
      "Soporte PQR (SLA CO), retractos Ley 1480, garantías, reseñas, CRM y venta asistida",
    piiAccess: "Enmascarado server-side en CRM/posventa (sin fusión ni supresión)",
    financialVisibility: "Pagos y facturas en lectura para orientar al comprador",
    escalatesTo: "Finanzas (confirmar pagos), Logística (bodega) y Anillo 1 (Ley 1581)",
  },
  CMS_EDITOR: {
    primaryScope: "Páginas CMS, Modo edición en tienda, Mediateca R2, Redirecciones SEO y reseñas",
    piiAccess: "Sin acceso a CRM, clientes, pedidos ni PII",
    financialVisibility: "Sin acceso financiero; catálogo en lectura sin costos WAC",
    escalatesTo: "Gerente de Tienda / Anillo 1 para actualizar privacyPolicyVersion",
  },
};

export function getRoleDetailMatrix(): readonly AdminRoleDetailRow[] {
  return (Object.keys(roleDetailDescriptions) as AdminRoleValue[]).map((role) => ({
    role,
    ring: adminRing(role),
    ...roleDetailDescriptions[role],
    moduleCount: adminNavigation(role).length,
    permissionCount: adminPermissions.filter((perm) => hasAdminPermission(role, perm)).length,
    canUseStepUpMfa: true,
  }));
}
