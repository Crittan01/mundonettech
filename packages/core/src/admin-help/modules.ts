import type { AdminModuleGuide } from "./types.js";

type ModuleSeed = {
  readonly id: string;
  readonly route: string;
  readonly title: string;
  readonly groupId: AdminModuleGuide["groupId"];
  readonly groupTitle: string;
  readonly area: AdminModuleGuide["area"];
  readonly readPermission: AdminModuleGuide["readPermission"];
  readonly writePermission: AdminModuleGuide["writePermission"];
  readonly requiresStepUpMfa: boolean;
  readonly summary: string;
  readonly purpose: string;
  readonly whenToUse: readonly string[];
  readonly concepts: readonly { readonly term: string; readonly definition: string }[];
  readonly procedures: AdminModuleGuide["procedures"];
  readonly cautions: readonly string[];
  readonly dontTouch: readonly string[];
  readonly checklist: readonly string[];
  readonly faqs: readonly { readonly question: string; readonly answer: string }[];
  readonly relatedModuleIds: readonly string[];
  readonly relatedPlaybookIds: readonly string[];
  readonly keywords: readonly string[];
};

const seeds: readonly ModuleSeed[] = [
  {
    id: "mod-dashboard",
    route: "/admin",
    title: "Dashboard",
    groupId: "principal",
    groupTitle: "Principal",
    area: "operacion",
    readPermission: "dashboard:read",
    writePermission: null,
    requiresStepUpMfa: false,
    summary: "Tablero ejecutivo con KPIs comerciales, insights priorizados y embudo de conversión.",
    purpose:
      "Ofrece la vista ejecutiva consolidada del negocio en hora Bogotá, combinando ingresos netos, alertas accionables e indicadores de conversión según tu rol.",
    whenToUse: [
      "Al iniciar tu turno para detectar alertas críticas o caídas de conversión.",
      "Para comparar desempeño entre ventanas de 7, 30 y 90 días sin exportar datos.",
    ],
    concepts: [
      {
        term: "Insights priorizados",
        definition:
          "Tarjetas automáticas calculadas desde PostgreSQL que destacan cuellos de botella operativos o fiscales según los permisos de tu rol.",
      },
      {
        term: "Embudo comercial diario",
        definition:
          "Contadores agregados sin PII desde vista de producto hasta pedido pagado en zona horaria America/Bogota.",
      },
    ],
    procedures: [
      {
        id: "proc-dashboard-revisar-periodo",
        title: "Analizar el pulso del negocio por ventana temporal",
        goal: "Detectar cambios de conversión y saltar a las colas urgentes del día.",
        steps: [
          "Alterna entre 7, 30 y 90 días en el selector superior del tablero.",
          "Revisa primero los insights en tono crítico o de advertencia y usa su enlace directo al módulo correspondiente.",
          "Contrasta la tasa de producto a carrito y de pedido confirmado a pagado antes de abrir la Bandeja de hoy.",
        ],
        expected: "Identificas las prioridades reales de tu turno en menos de dos minutos.",
      },
    ],
    cautions: [
      "Los indicadores se filtran estrictamente según tus permisos RBAC; si un módulo no te corresponde, sus KPIs no aparecen.",
    ],
    dontTouch: [
      "No tomes decisiones contables definitivas sin verificar el detalle conciliado en Finanzas.",
    ],
    checklist: [
      "Alterna entre 7, 30 y 90 días para evaluar tendencia comercial y conversión.",
      "Atiende primero cualquier insight crítico antes de iniciar tareas rutinarias.",
    ],
    faqs: [
      {
        question: "¿Por qué otro compañero ve más tarjetas en el Dashboard?",
        answer:
          "Cada tarjeta depende de los permisos RBAC asignados al rol (pedidos, pagos, finanzas o auditoría).",
      },
    ],
    relatedModuleIds: ["mod-hoy", "mod-notificaciones", "mod-finanzas"],
    relatedPlaybookIds: ["flujo-apertura-y-cierre-turno"],
    keywords: ["dashboard", "inicio", "kpi", "insights", "conversion", "embudo"],
  },
  {
    id: "mod-hoy",
    route: "/admin/hoy",
    title: "Bandeja de hoy",
    groupId: "principal",
    groupTitle: "Principal",
    area: "operacion",
    readPermission: "dashboard:read",
    writePermission: null,
    requiresStepUpMfa: false,
    summary:
      "Colas accionables del turno: pedidos por alistar, envíos vencidos, cobros y reembolsos.",
    purpose:
      "Agrupa el trabajo urgente que requiere acción humana inmediata para cumplir la promesa de entrega y el cierre financiero diario.",
    whenToUse: [
      "Al iniciar y cerrar turno para dejar en cero los pendientes críticos.",
      "Cuando una alerta del Dashboard te redirija a revisar pedidos o pagos manuales.",
    ],
    concepts: [
      {
        term: "Cola accionable",
        definition:
          "Listado vivo de registros abiertos (pedidos pagados sin alistar, pagos manuales o fallos del outbox) filtrado por tu rol.",
      },
    ],
    procedures: [
      {
        id: "proc-hoy-despejar-colas",
        title: "Priorizar y despejar pendientes del día",
        goal: "Reducir retrasos en despacho y validación de pagos.",
        steps: [
          "Revisa primero los envíos fuera de promesa y los pedidos pagados pendientes de alistamiento.",
          "Si tienes permisos de pagos, verifica transferencias pendientes y reembolsos aprobados.",
          "Abre cada registro desde su enlace directo y regresa a confirmar que el contador disminuyó.",
        ],
        expected: "Todas las colas críticas de tu área quedan atendidas o escaladas.",
      },
    ],
    cautions: [
      "La bandeja nunca muestra PII completa; abre la ficha del registro cuando necesites operar con trazabilidad.",
    ],
    dontTouch: [
      "No ignores eventos fallidos del outbox: escálalos a Anillo 1 si no tienes acceso a integraciones.",
    ],
    checklist: [
      "Atiende primero pedidos pagados por alistar y envíos fuera de promesa.",
      "Verifica pagos manuales, reembolsos y eventos fallidos antes de cerrar turno.",
    ],
    faqs: [
      {
        question: "¿Cada cuánto se actualizan las colas?",
        answer: "En tiempo real contra PostgreSQL en cada carga o tras ejecutar una acción.",
      },
    ],
    relatedModuleIds: ["mod-dashboard", "mod-notificaciones", "mod-pedidos", "mod-logistica"],
    relatedPlaybookIds: ["flujo-apertura-y-cierre-turno", "flujo-pedido-pago-y-despacho-serial"],
    keywords: ["hoy", "bandeja", "cola", "pendientes", "turno", "alistar"],
  },
  {
    id: "mod-notificaciones",
    route: "/admin/notificaciones",
    title: "Notificaciones",
    groupId: "principal",
    groupTitle: "Principal",
    area: "operacion",
    readPermission: "dashboard:read",
    writePermission: "dashboard:read",
    requiresStepUpMfa: true,
    summary: "Buzón de alertas operativas filtrables por severidad y estado de lectura individual.",
    purpose:
      "Centraliza las alertas generadas automáticamente por pagos, posventa, CRM, canales y respaldos para tu rol.",
    whenToUse: [
      "Cuando el contador de la barra lateral o superior indique alertas sin leer.",
      "Para confirmar que un incidente crítico ya fue revisado por ti.",
    ],
    concepts: [
      {
        term: "Lectura individual",
        definition:
          "Marcar una notificación como leída registra tu recibo personal sin ocultarla para otros roles del equipo.",
      },
    ],
    procedures: [
      {
        id: "proc-notif-revisar",
        title: "Filtrar y gestionar alertas críticas",
        goal: "Verificar cada alerta en su módulo de origen antes de marcarla como leída.",
        requiresWrite: true,
        steps: [
          "Filtra por severidad Crítica o Atención y estado Sin leer.",
          "Abre el enlace directo del caso (pedido, retracto, garantía, soporte o canal) para confirmar su estado.",
          "Regresa y marca la notificación como leída con tu MFA vigente.",
        ],
        expected: "El contador de notificaciones refleja solo alertas realmente pendientes.",
      },
    ],
    cautions: ["Marcar todo como leído no resuelve el incidente subyacente en el módulo."],
    dontTouch: [
      "No marques como leídas alertas críticas de pagos tardíos o canal desconectado sin verificar el caso.",
    ],
    checklist: [
      "Prioriza alertas críticas antes de las informativas.",
      "Verifica el enlace destino antes de marcar como leída.",
    ],
    faqs: [
      {
        question: "¿Si marco una alerta como leída se le borra al resto del equipo?",
        answer: "No. El registro de lectura es personal por administrador y queda auditado.",
      },
    ],
    relatedModuleIds: ["mod-hoy", "mod-dashboard", "mod-ayuda"],
    relatedPlaybookIds: ["flujo-apertura-y-cierre-turno"],
    keywords: ["notificaciones", "alertas", "avisos", "criticas", "sin leer"],
  },
  {
    id: "mod-pedidos",
    route: "/admin/pedidos",
    title: "Pedidos",
    groupId: "ventas",
    groupTitle: "Ventas",
    area: "pedidos",
    readPermission: "orders:read",
    writePermission: "fulfillment:write",
    requiresStepUpMfa: true,
    summary: "Supervisión integral de órdenes retail y B2B, pagos, bultos, seriales y reembolsos.",
    purpose:
      "Permite auditar el ciclo de vida completo de cada pedido desde la reserva de stock hasta la entrega, factura y devoluciones vinculadas.",
    whenToUse: [
      "Para verificar si un pedido ya está pagado (PAID) antes de alistar o despachar.",
      "Para consultar línea de tiempo, bultos, seriales asignados y solicitar reembolsos directos.",
    ],
    concepts: [
      {
        term: "Vista 360 del pedido",
        definition:
          "Ficha /admin/pedidos/[id] que reúne ítems, pagos, envíos, seriales, facturas DIAN y posventa vinculada.",
      },
      {
        term: "Reserva de inventario",
        definition:
          "Bloqueo temporal de unidades mientras se confirma el pago para evitar sobreventa concurrente.",
      },
    ],
    procedures: [
      {
        id: "proc-pedidos-auditar",
        title: "Verificar un pedido antes del despacho",
        goal: "Confirmar pago capturado y datos de entrega antes de alistar.",
        steps: [
          "Filtra en /admin/pedidos por número de pedido (PREFIJO-YYYY-NNNN) o estado de pago PAID.",
          "Abre la ficha /admin/pedidos/[id] y revisa el bloque de pagos y reservas.",
          "Usa los enlaces superiores para saltar a Logística, Pagos, Facturación o Retractos.",
        ],
        expected: "Cero despachos de pedidos impagos o con reserva expirada.",
      },
      {
        id: "proc-pedidos-reembolso",
        title: "Solicitar un reembolso administrativo directo",
        goal: "Registrar una devolución de dinero exacta en pesos COP enteros cuando no existe RMA activo.",
        requiresWrite: true,
        steps: [
          "Abre la ficha del pedido y selecciona la pestaña de pagos y reembolsos.",
          "Elige las líneas exactas a reembolsar y confirma con step-up MFA vigente.",
          "Si el reembolso nació desde un retracto o garantía, gestiónalo desde /admin/retractos o /admin/garantias.",
        ],
        expected: "El reembolso queda trazado con llave de idempotencia y auditoría.",
      },
    ],
    cautions: [
      "Los datos personales del destinatario se enmascaran en servidor según tu rol RBAC.",
    ],
    dontTouch: [
      "Nunca canceles manualmente un reembolso ligado a posventa desde el pedido; hazlo desde Retractos o Garantías.",
    ],
    checklist: [
      "Valida paymentStatus PAID (o COD habilitado) antes de alistar.",
      "Verifica si las líneas requieren asignación de Serial o IMEI.",
    ],
    faqs: [
      {
        question: "¿Por qué no puedo cancelar un reembolso desde el pedido?",
        answer:
          "Cuando un reembolso está vinculado a un ReturnRequest o WarrantyClaim, debe cancelarse desde su flujo en /admin/retractos o /admin/garantias para mantener cuadre atómico.",
      },
    ],
    relatedModuleIds: ["mod-logistica", "mod-pagos", "mod-facturacion", "mod-retractos"],
    relatedPlaybookIds: ["flujo-pedido-pago-y-despacho-serial", "flujo-retracto-garantia-y-pqr"],
    keywords: ["pedidos", "ordenes", "compras", "recibos", "reembolsos", "ventas"],
  },
  {
    id: "mod-venta-asistida",
    route: "/admin/venta-asistida",
    title: "Venta asistida",
    groupId: "ventas",
    groupTitle: "Ventas",
    area: "comercial",
    readPermission: "sales:read",
    writePermission: "sales:write",
    requiresStepUpMfa: true,
    summary: "Carritos asistidos y enlaces de pago de un solo uso (/pagar/[token]).",
    purpose:
      "Permite armar carritos a la medida para clientes atendidos por WhatsApp o teléfono y enviarles un enlace seguro de pago único.",
    whenToUse: [
      "Cuando un cliente solicita ayuda para armar una compra de varios productos.",
      "Para enviar un enlace de pago con vigencia limitada y trazabilidad del asesor.",
    ],
    concepts: [
      {
        term: "Enlace de pago único (/pagar/[token])",
        definition:
          "Token criptográfico de un solo uso almacenado únicamente como hash en base de datos que expira al completarse o vencer.",
      },
    ],
    procedures: [
      {
        id: "proc-venta-asistida-crear",
        title: "Emitir un enlace de venta asistida",
        goal: "Entregar al cliente un carrito listo para pagar sin exponer el token en notas públicas.",
        requiresWrite: true,
        steps: [
          "Crea el carrito asistido en /admin/venta-asistida seleccionando variantes con stock disponible.",
          "Confirma precios finales en COP enteros y vigencia del enlace con MFA reciente.",
          "Copia el enlace /pagar/[token] una sola vez y entrégalo al cliente por canal privado.",
        ],
        expected: "El cliente completa su pago con los ítems y precios exactos configurados.",
      },
    ],
    cautions: [
      "Verifica stock disponible antes de compartir el enlace; la reserva definitiva ocurre al iniciar el pago.",
    ],
    dontTouch: [
      "Jamás pegues el token crudo en comentarios públicos, tickets abiertos ni correos masivos.",
    ],
    checklist: [
      "Confirma disponibilidad real de cada SKU antes de generar el enlace.",
      "Verifica que el correo del cliente (si se vincula) sea exacto.",
    ],
    faqs: [
      {
        question: "¿Puede reutilizarse un enlace de venta asistida?",
        answer: "No. Al aceptarse o expirar queda invalidado automáticamente.",
      },
    ],
    relatedModuleIds: ["mod-pedidos", "mod-cupones", "mod-catalogo"],
    relatedPlaybookIds: ["flujo-promociones-y-venta-asistida"],
    keywords: ["venta asistida", "enlaces", "pagar", "vendedor", "cotizacion"],
  },
  {
    id: "mod-b2b",
    route: "/admin/b2b",
    title: "Canal B2B",
    groupId: "ventas",
    groupTitle: "Ventas",
    area: "clientes",
    readPermission: "b2b:read",
    writePermission: "b2b:write",
    requiresStepUpMfa: true,
    summary:
      "Oportunidades empresariales, listas de precios B2B, propuestas versionadas y Copiloto 0-PII.",
    purpose:
      "Gestiona ventas corporativas con precios congelados por versión de propuesta, enlaces seguros (/propuesta/[token]) y asistencia analítica sin exponer PII.",
    whenToUse: [
      "Cuando llega un requerimiento corporativo desde /empresas.",
      "Para emitir o versionar propuestas formales con vigencia controlada.",
    ],
    concepts: [
      {
        term: "Propuesta sellada B2B",
        definition:
          "Versión inmutable de cotización cuyos precios e impuestos quedan congelados al emitirse y generan un carrito aislado sin cupones genéricos.",
      },
      {
        term: "Copiloto 0-PII",
        definition:
          "Asistente comercial que recibe solo agregados numéricos anónimos (cero correos, nombres o NIT) para sugerir seguimiento.",
      },
    ],
    procedures: [
      {
        id: "proc-b2b-emitir-propuesta",
        title: "Calificar oportunidad y emitir propuesta B2B",
        goal: "Enviar una cotización corporativa vinculada a lista de precios activa.",
        requiresWrite: true,
        steps: [
          "Abre la oportunidad en /admin/b2b/[id] y verifica organización, requisitos y lista de precios asignada.",
          "Crea una nueva versión de propuesta verificando techo contra precio de catálogo y vigencia.",
          "Emite la versión con MFA reciente y comparte el enlace seguro /propuesta/[token] al contacto autorizado.",
        ],
        expected: "La empresa revisa y acepta la propuesta generando un pedido B2B trazado.",
      },
    ],
    cautions: [
      "Las propuestas emitidas no se editan in-place; cualquier cambio exige una nueva versión.",
    ],
    dontTouch: [
      "No ingreses datos personales sensibles en campos pensados para notas agregadas del Copiloto.",
    ],
    checklist: [
      "Verifica vigencia y precios contra el techo de catálogo antes de emitir.",
      "Revisa oportunidades próximas a vencer en el tablero principal B2B.",
    ],
    faqs: [
      {
        question: "¿Un cliente B2B puede aplicar cupones retail sobre una propuesta?",
        answer: "No. Las propuestas B2B crean un carrito aislado con precios congelados.",
      },
    ],
    relatedModuleIds: ["mod-crm", "mod-mayorista", "mod-pedidos"],
    relatedPlaybookIds: ["flujo-venta-corporativa-b2b"],
    keywords: ["b2b", "empresas", "propuestas", "corporativo", "copiloto", "listas"],
  },
  {
    id: "mod-crm",
    route: "/admin/crm",
    title: "Clientes (CRM 360)",
    groupId: "ventas",
    groupTitle: "Ventas",
    area: "clientes",
    readPermission: "crm:read",
    writePermission: "crm:write",
    requiresStepUpMfa: true,
    summary:
      "Organizaciones, ficha 360 de contactos, tareas, fusiones reversibles y supresión Ley 1581.",
    purpose:
      "Unifica el historial comercial y de consentimientos de cada persona u organización aplicando máscara PII server-side y gobierno estricto de identidad.",
    whenToUse: [
      "Para revisar historial de compras, actividades, consentimientos y tareas de seguimiento.",
      "En Anillo 1, para aprobar fusiones de duplicados o ejecutar supresión Hábeas Data.",
    ],
    concepts: [
      {
        term: "Fusión reversible de identidades",
        definition:
          "Consolidación auditable de dos contactos duplicados restringida a Anillo 1 que conserva trazabilidad para revertirse.",
      },
      {
        term: "Supresión Ley 1581",
        definition:
          "Anonimización irreversible de datos personales del contacto cuando no existen obligaciones fiscales o posventa bloqueantes.",
      },
    ],
    procedures: [
      {
        id: "proc-crm-registrar-tarea",
        title: "Registrar actividad y tarea en la ficha 360",
        goal: "Dejar trazabilidad comercial sin almacenar datos sensibles de pago.",
        requiresWrite: true,
        steps: [
          "Busca el contacto en /admin/crm y abre /admin/crm/[contactId].",
          "Revisa consentimientos vigentes e identidades verificadas.",
          "Registra la actividad o tarea con prioridad y fecha de vencimiento con MFA vigente.",
        ],
        expected:
          "El seguimiento queda visible para el equipo autorizado y genera alerta si vence.",
      },
    ],
    cautions: [
      "Fusión (crm:merge) y supresión (crm:suppress) están reservadas exclusivamente a Anillo 1.",
    ],
    dontTouch: [
      "Nunca escribas números de tarjeta, contraseñas o documentos completos en notas libres de actividad.",
    ],
    checklist: [
      "Valida consentimiento vigente antes de programar contactos comerciales.",
      "Verifica bloqueos financieros o RMA abiertos antes de tramitar supresión.",
    ],
    faqs: [
      {
        question: "¿Por qué los correos aparecen enmascarados en las listas?",
        answer:
          "Para reducir exposición accidental de PII según el principio de mínimo privilegio.",
      },
    ],
    relatedModuleIds: ["mod-b2b", "mod-newsletter", "mod-segmentos", "mod-fidelizacion"],
    relatedPlaybookIds: ["flujo-crm-fidelizacion-y-recuperacion", "flujo-venta-corporativa-b2b"],
    keywords: ["crm", "clientes", "contactos", "organizaciones", "duplicados", "habeas data"],
  },
  {
    id: "mod-soporte",
    route: "/admin/soporte",
    title: "Soporte y PQR",
    groupId: "servicio",
    groupTitle: "Servicio al cliente",
    area: "pedidos",
    readPermission: "postsale:read",
    writePermission: "postsale:write",
    requiresStepUpMfa: true,
    summary:
      "Cola dedicada de tickets, peticiones, quejas y reclamos con vencimiento SLA Colombia.",
    purpose:
      "Gestiona las solicitudes de clientes autenticados e invitados OTP respetando los términos legales de respuesta en días hábiles colombianos.",
    whenToUse: [
      "Para responder y resolver tickets PQR priorizando los de SLA vencido o próximo a vencer.",
      "Para cerrar un caso únicamente cuando ya exista resolución registrada.",
    ],
    concepts: [
      {
        term: "SLA PQR Colombia",
        definition:
          "Vencimiento calculado con los 18 festivos oficiales de Colombia: 10 días hábiles para consultas y 15 días hábiles para reclamos.",
      },
    ],
    procedures: [
      {
        id: "proc-soporte-responder",
        title: "Responder y resolver un ticket PQR",
        goal: "Entregar respuesta clara dentro del SLA y documentar el cierre.",
        requiresWrite: true,
        steps: [
          "Filtra por estado Abierto o busca el número de pedido/ticket en /admin/soporte.",
          "Revisa el historial de mensajes y redacta la respuesta en tuteo claro (mínimo 2 caracteres).",
          "Selecciona el nuevo estado (En progreso, Esperando cliente o Resuelto) y confirma con MFA reciente.",
        ],
        expected:
          "El mensaje persiste en la conversación del cliente y actualiza el estado del SLA.",
      },
    ],
    cautions: [
      "Los roles sin postsale:write (como Logística o Finanzas) ven la cola en solo lectura.",
    ],
    dontTouch: ["No cierres una PQR sin haber enviado la respuesta resolutiva al cliente."],
    checklist: [
      "Prioriza primero tickets con SLA vencido (etiqueta crítica).",
      "Verifica el pedido vinculado antes de prometer reembolsos o despachos.",
    ],
    faqs: [
      {
        question: "¿Un comprador invitado puede abrir un ticket PQR?",
        answer: "Sí, mediante verificación OTP desde /rastrear sin necesidad de crear cuenta.",
      },
    ],
    relatedModuleIds: ["mod-retractos", "mod-garantias", "mod-resenas", "mod-pedidos"],
    relatedPlaybookIds: ["flujo-retracto-garantia-y-pqr"],
    keywords: ["soporte", "pqr", "tickets", "sla", "servicio al cliente"],
  },
  {
    id: "mod-retractos",
    route: "/admin/retractos",
    title: "Retractos y cambios",
    groupId: "servicio",
    groupTitle: "Servicio al cliente",
    area: "pedidos",
    readPermission: "postsale:read",
    writePermission: "postsale:write",
    requiresStepUpMfa: true,
    summary: "Devoluciones y cambios bajo Ley 1480 (5 días hábiles CO) con reembolso sincronizado.",
    purpose:
      "Tramita solicitudes de retracto y cambio por línea entregada garantizando cálculo legal exacto con festivos de Colombia y cuadre financiero atómico.",
    whenToUse: [
      "Cuando un cliente solicita devolución o cambio dentro de la ventana legal tras la entrega.",
      "Al recibir físicamente la unidad devuelta en bodega para avanzar al cierre financiero.",
    ],
    concepts: [
      {
        term: "Derecho de retracto (Ley 1480)",
        definition:
          "Plazo de 5 días hábiles desde la entrega efectiva calculado con el calendario oficial colombiano.",
      },
      {
        term: "Reembolso atómico",
        definition:
          "Al aprobar una devolución, el registro de reembolso financiero se crea o cancela en la misma transacción.",
      },
    ],
    procedures: [
      {
        id: "proc-retractos-moderar",
        title: "Aprobar, recibir y cerrar un retracto",
        goal: "Ejecutar transiciones ordenadas con nota auditable y cuadre de reembolso.",
        requiresWrite: true,
        steps: [
          "Ubica la solicitud en /admin/retractos por número de pedido o estado.",
          "Selecciona la transición permitida (Aprobar, Recibir en bodega, Rechazar o Cancelar) y escribe una nota de al menos 10 caracteres.",
          "Confirma con step-up MFA; al aprobar se sincroniza el reembolso y al cancelar se revierte atómicamente.",
        ],
        expected:
          "Inventario, estado de devolución y libro de reembolsos quedan 100 % consistentes.",
      },
    ],
    cautions: [
      "Las transiciones usan bloqueo optimista por versión; recarga si otro operador actualizó el caso.",
    ],
    dontTouch: [
      "Nunca apruebes devolución física sin registrar la recepción verificada en bodega cuando corresponda.",
    ],
    checklist: [
      "Valida la fecha de entrega y los 5 días hábiles colombianos.",
      "Incluye siempre una nota operativa clara de al menos 10 caracteres.",
    ],
    faqs: [
      {
        question: "¿Qué pasa si cancelo un retracto ya aprobado?",
        answer:
          "El reembolso asociado se cancela automáticamente en la misma transacción si aún no fue ejecutado.",
      },
    ],
    relatedModuleIds: ["mod-garantias", "mod-soporte", "mod-pedidos", "mod-pagos"],
    relatedPlaybookIds: ["flujo-retracto-garantia-y-pqr"],
    keywords: ["retractos", "devoluciones", "cambios", "rma", "ley 1480"],
  },
  {
    id: "mod-garantias",
    route: "/admin/garantias",
    title: "Garantías por serial",
    groupId: "servicio",
    groupTitle: "Servicio al cliente",
    area: "pedidos",
    readPermission: "postsale:read",
    writePermission: "postsale:write",
    requiresStepUpMfa: true,
    summary: "Reclamos de garantía técnica vinculados a Serial o IMEI despachado.",
    purpose:
      "Valida la trazabilidad exacta del equipo despachado (Serial/IMEI) antes de autorizar diagnóstico, reparación, reposición o devolución.",
    whenToUse: [
      "Cuando un cliente reporta falla técnica en un equipo cubierto por garantía.",
      "Para registrar recepción física del serial devuelto y emitir dictamen técnico.",
    ],
    concepts: [
      {
        term: "Trazabilidad por Serial/IMEI",
        definition:
          "Vínculo inmutable entre la unidad despachada al pedido y el reclamo de garantía para impedir suplantación de equipos.",
      },
    ],
    procedures: [
      {
        id: "proc-garantias-evaluar",
        title: "Evaluar y dictaminar una garantía serializada",
        goal: "Verificar serial físico y resolver la garantía con trazabilidad completa.",
        requiresWrite: true,
        steps: [
          "Filtra el caso en /admin/garantias por número de pedido o estado.",
          "Confirma que el Serial o IMEI recibido coincida con el kardex despachado.",
          "Aplica la transición correspondiente con diagnóstico técnico (mínimo 10 caracteres) y MFA vigente.",
        ],
        expected: "El dictamen queda auditado y el cliente recibe actualización en su cuenta.",
      },
    ],
    cautions: [
      "Un serial despachado en otro pedido o no verificado en recepción impide aprobar reposición.",
    ],
    dontTouch: [
      "No apruebes reposición o reembolso de garantía sin verificar el serial físico devuelto.",
    ],
    checklist: [
      "Verifica coincidencia exacta de Serial/IMEI contra el envío original.",
      "Documenta el diagnóstico técnico completo en la nota de resolución.",
    ],
    faqs: [
      {
        question: "¿Quién puede ver garantías sin editarlas?",
        answer:
          "Logística, Compras y Finanzas tienen lectura para trazabilidad; Soporte y Gerencia ejecutan transiciones.",
      },
    ],
    relatedModuleIds: ["mod-retractos", "mod-soporte", "mod-logistica"],
    relatedPlaybookIds: ["flujo-retracto-garantia-y-pqr"],
    keywords: ["garantias", "serial", "imei", "reclamos", "diagnostico"],
  },
  {
    id: "mod-resenas",
    route: "/admin/resenas",
    title: "Reseñas",
    groupId: "servicio",
    groupTitle: "Servicio al cliente",
    area: "pedidos",
    readPermission: "reviews:read",
    writePermission: "reviews:write",
    requiresStepUpMfa: true,
    summary:
      "Moderación MFA de reseñas de compras entregadas y selección de destacadas en portada.",
    purpose:
      "Garantiza que solo opiniones reales de pedidos entregados se publiquen en la tienda, el promedio de estrellas y el JSON-LD SEO.",
    whenToUse: [
      "Para aprobar o rechazar reseñas pendientes enviadas por compradores verificados.",
      "Para destacar las mejores reseñas verificadas en la portada de la tienda.",
    ],
    concepts: [
      {
        term: "Compra verificada",
        definition:
          "Solo pedidos en estado DELIVERED habilitan el envío de reseña; ninguna opinión anónima entra a moderación.",
      },
    ],
    procedures: [
      {
        id: "proc-resenas-moderar",
        title: "Moderar y destacar una reseña verificada",
        goal: "Publicar opiniones auténticas e invalidar al instante la caché del producto.",
        requiresWrite: true,
        steps: [
          "Revisa el texto y calificación de cada reseña pendiente en /admin/resenas.",
          "Elige Publicada o Rechazada, agrega una nota de moderación y confirma con MFA reciente.",
          "Si deseas exhibirla en inicio, activa la marca Destacada.",
        ],
        expected: "La PDP y la vitrina de portada reflejan el cambio inmediatamente.",
      },
    ],
    cautions: [
      "Las reseñas rechazadas jamás aparecen en los cálculos de rating público ni en JSON-LD.",
    ],
    dontTouch: [
      "No edites ni alteres el contenido textual original del cliente; solo modera su estado.",
    ],
    checklist: [
      "Revisa que no incluya datos personales de terceros o lenguaje ofensivo.",
      "Confirma que el producto siga activo antes de marcarla como Destacada.",
    ],
    faqs: [
      {
        question: "¿Puede el Editor CMS moderar reseñas?",
        answer:
          "Sí. CMS_EDITOR cuenta con reviews:write para curar la vitrina editorial y portada.",
      },
    ],
    relatedModuleIds: ["mod-soporte", "mod-catalogo", "mod-paginas"],
    relatedPlaybookIds: ["flujo-retracto-garantia-y-pqr"],
    keywords: ["resenas", "calificaciones", "opiniones", "destacadas", "moderacion"],
  },
  {
    id: "mod-catalogo",
    route: "/admin/catalogo",
    title: "Productos",
    groupId: "catalogo",
    groupTitle: "Catálogo",
    area: "comercial",
    readPermission: "catalog:read",
    writePermission: "catalog:write",
    requiresStepUpMfa: true,
    summary: "Gestión de productos, variantes, precios COP, medios R2, GTIN/EAN y compras WAC.",
    purpose:
      "Es la fuente de verdad del catálogo vendible en tienda, comparación, feeds de Google/Meta y sincronización de canales.",
    whenToUse: [
      "Para crear nuevos productos (/admin/catalogo/nuevo) o editar fichas (/admin/catalogo/[id]).",
      "Para subir imágenes R2, ajustar atributos, verificar visibilidad en tienda y recepcionar compras.",
    ],
    concepts: [
      {
        term: "Visibilidad en tienda",
        definition:
          "Chip automático que indica si el producto está En tienda, Sin stock, Inactivo, Borrador o Archivado.",
      },
      {
        term: "Costo promedio ponderado (WAC)",
        definition:
          "Costo unitario en pesos COP enteros recalculado automáticamente al recepcionar órdenes de compra.",
      },
    ],
    procedures: [
      {
        id: "proc-catalogo-crear",
        title: "Crear y publicar un producto con variante válida",
        goal: "Llevar un nuevo SKU a la tienda con precios enteros, GTIN/EAN y medios R2.",
        requiresWrite: true,
        steps: [
          "Abre /admin/catalogo/nuevo y completa nombre, slug limpio, marca, categoría y grupo tributario.",
          "Configura la variante inicial (SKU, precio COP, EAN/GTIN y si requiere Serial/IMEI).",
          "En la ficha creada sube imágenes validadas a R2, registra stock inicial y cambia estado a Activo.",
        ],
        expected:
          "El chip cambia a En tienda e invalida automáticamente caché de catálogo y feeds.",
      },
    ],
    cautions: [
      "Los costos WAC solo son visibles para roles con catalog:write (principio de mínimo privilegio).",
    ],
    dontTouch: [
      "No archives productos con existencias físicas o pedidos abiertos; el sistema lo bloqueará.",
    ],
    checklist: [
      "Valida dígitos de control GTIN/EAN y dimensiones reales para envío.",
      "Confirma visibilidad En tienda antes de enlazar el producto en campañas o CMS.",
    ],
    faqs: [
      {
        question: "¿Por qué CMS_EDITOR no ve el costo de compra?",
        answer:
          "CMS_EDITOR solo tiene lectura de catálogo para curar grillas editoriales sin exponer márgenes.",
      },
    ],
    relatedModuleIds: ["mod-inventario", "mod-categorias", "mod-canales"],
    relatedPlaybookIds: ["flujo-catalogo-y-stock-wac"],
    keywords: ["catalogo", "productos", "sku", "variantes", "wac", "gtin", "medios"],
  },
  {
    id: "mod-inventario",
    route: "/admin/inventario",
    title: "Inventario y alertas de stock",
    groupId: "catalogo",
    groupTitle: "Catálogo",
    area: "comercial",
    readPermission: "catalog:read",
    writePermission: "catalog:write",
    requiresStepUpMfa: true,
    summary:
      "Existencias por bodega, unidades comprometidas, colchón de seguridad y ajustes auditados.",
    purpose:
      "Controla la disponibilidad vendible real (`físico - comprometido - colchón`) con bloqueos seguros y registro inmutable en kardex.",
    whenToUse: [
      "Para consultar alertas de stock bajo o agotado por variante y bodega.",
      "Para ejecutar ajustes auditados de existencias o colchón en variantes no serializadas.",
    ],
    concepts: [
      {
        term: "Stock disponible",
        definition:
          "Unidades vendibles calculadas en servidor como existencias físicas menos comprometidas en pedidos menos colchón de seguridad.",
      },
    ],
    procedures: [
      {
        id: "proc-inventario-ajustar",
        title: "Ejecutar un ajuste auditado de existencias",
        goal: "Corregir stock físico o colchón respetando unidades ya comprometidas.",
        requiresWrite: true,
        steps: [
          "Filtra la variante y bodega en /admin/inventario.",
          "Verifica que las existencias nuevas sean mayores o iguales a las unidades comprometidas.",
          "Registra un motivo operativo claro y guarda con MFA reciente.",
        ],
        expected: "El kardex guarda el movimiento y la PDP actualiza disponibilidad al instante.",
      },
    ],
    cautions: [
      "Las variantes con seguimiento por Serial o IMEI bloquean ajustes manuales directos.",
    ],
    dontTouch: [
      "Nunca intentes bajar existencias físicas por debajo de las unidades comprometidas en pedidos activos.",
    ],
    checklist: [
      "Revisa físico, comprometido, colchón y disponible proyectado antes de guardar.",
      "Documenta siempre el motivo operativo del ajuste.",
    ],
    faqs: [
      {
        question: "¿Cómo ingreso stock de productos con IMEI o Serial?",
        answer:
          "Mediante recepción controlada de compras o carga de seriales, no por ajuste manual libre.",
      },
    ],
    relatedModuleIds: ["mod-catalogo", "mod-logistica", "mod-canales"],
    relatedPlaybookIds: ["flujo-catalogo-y-stock-wac"],
    keywords: ["inventario", "stock", "existencias", "bodega", "colchon", "kardex"],
  },
  {
    id: "mod-categorias",
    route: "/admin/categorias",
    title: "Categorías y marcas",
    groupId: "catalogo",
    groupTitle: "Catálogo",
    area: "comercial",
    readPermission: "catalog:read",
    writePermission: "catalog:write",
    requiresStepUpMfa: true,
    summary: "Administración del árbol de categorías, subcategorías y marcas del catálogo.",
    purpose:
      "Mantiene limpia la taxonomía pública (/categoria/[slug] y /marca/[slug]) con slugs estables y protección contra archivo con productos activos.",
    whenToUse: [
      "Al incorporar una nueva línea de productos o marca oficial al catálogo.",
      "Para reorganizar jerarquías de categorías padre e hijas.",
    ],
    concepts: [
      {
        term: "Slug taxonómico",
        definition:
          "Identificador en minúsculas y guiones que forma la URL SEO estable de la categoría o marca.",
      },
    ],
    procedures: [
      {
        id: "proc-categorias-crear",
        title: "Crear o actualizar una categoría o marca",
        goal: "Publicar taxonomía consistente e invalidar menús de la tienda.",
        requiresWrite: true,
        steps: [
          "Abre /admin/categorias y elige la pestaña Categorías o Marcas.",
          "Define nombre, slug SEO en minúsculas y categoría padre si aplica.",
          "Guarda con step-up MFA para propagar el cambio de inmediato al storefront.",
        ],
        expected:
          "La nueva categoría o marca aparece disponible en filtros y creación de productos.",
      },
    ],
    cautions: [
      "Cambiar slugs de categorías posicionadas en SEO requiere crear redirección 301 en /admin/redirecciones.",
    ],
    dontTouch: [
      "No archives categorías o marcas que aún tengan productos o subcategorías activas.",
    ],
    checklist: [
      "Usa slugs en minúsculas sin tildes ni espacios.",
      "Reasigna productos antes de archivar una taxonomía.",
    ],
    faqs: [
      {
        question: "¿Los cambios en categorías se ven enseguida en el menú de la tienda?",
        answer:
          "Sí. La acción invalida automáticamente las etiquetas de caché del catálogo y encabezado.",
      },
    ],
    relatedModuleIds: ["mod-catalogo", "mod-redirecciones"],
    relatedPlaybookIds: ["flujo-catalogo-y-stock-wac"],
    keywords: ["categorias", "subcategorias", "marcas", "taxonomia", "slug"],
  },
  {
    id: "mod-cupones",
    route: "/admin/cupones",
    title: "Cupones",
    groupId: "promociones",
    groupTitle: "Promociones",
    area: "comercial",
    readPermission: "pricing:read",
    writePermission: "pricing:write",
    requiresStepUpMfa: true,
    summary: "Cupones de descuento porcentual o monto fijo COP con vigencia Bogotá y topes.",
    purpose:
      "Controla campañas promocionales con reglas exactas en pesos COP enteros, exclusiones por producto/categoría y límites de uso totales y por cliente.",
    whenToUse: [
      "Para lanzar códigos promocionales (/admin/cupones/nuevo) o ajustar vigencias (/admin/cupones/[id]).",
      "Para auditar redenciones acumuladas y archivar campañas vencidas.",
    ],
    concepts: [
      {
        term: "Vigencia en hora Bogotá",
        definition:
          "Fechas de inicio y fin interpretadas estrictamente en America/Bogota (UTC-5) para evitar desfases nocturnos.",
      },
    ],
    procedures: [
      {
        id: "proc-cupones-crear",
        title: "Crear y activar un cupón promocional",
        goal: "Publicar un código con límites claros y cero errores de redondeo.",
        requiresWrite: true,
        steps: [
          "Entra a /admin/cupones/nuevo y define código en mayúsculas y nombre interno.",
          "Elige Porcentaje o Monto fijo COP, subtotal mínimo, tope de descuento y límites de uso.",
          "Configura fechas válidas de inicio/fin en hora Bogotá y guarda con MFA reciente.",
        ],
        expected: "El cupón queda persistido y validable en tiempo real en /carrito y /checkout.",
      },
    ],
    cautions: ["No se pueden mezclar porcentaje y monto fijo en el mismo cupón."],
    dontTouch: ["Evita activar cupones sin subtotal mínimo ni tope de usos en campañas abiertas."],
    checklist: [
      "Confirma que fecha fin sea posterior a fecha inicio.",
      "Revisa topes totales y por cliente antes de cambiar estado a Activo.",
    ],
    faqs: [
      {
        question: "¿Los cupones aplican sobre propuestas B2B?",
        answer: "No. Las propuestas B2B usan precios sellados independientes.",
      },
    ],
    relatedModuleIds: ["mod-mayorista", "mod-paquetes", "mod-venta-asistida"],
    relatedPlaybookIds: ["flujo-promociones-y-venta-asistida"],
    keywords: ["cupones", "descuentos", "codigos", "promociones", "ofertas"],
  },
  {
    id: "mod-mayorista",
    route: "/admin/mayorista",
    title: "Escalas mayoristas",
    groupId: "promociones",
    groupTitle: "Promociones",
    area: "comercial",
    readPermission: "pricing:read",
    writePermission: "pricing:write",
    requiresStepUpMfa: true,
    summary:
      "Tarifas automáticas por volumen con precedencia variante > producto > categoría > global.",
    purpose:
      "Premia compras por cantidad con precios unitarios enteros en COP recalculados en vivo sobre los carritos existentes.",
    whenToUse: [
      "Para configurar precios por volumen (/admin/mayorista/nuevo) o ajustar escalas (/admin/mayorista/[id]).",
      "Para verificar qué tarifa gana cuando existen varias escalas aplicables.",
    ],
    concepts: [
      {
        term: "Precedencia mayorista",
        definition:
          "Orden determinista de evaluación: Variante específica prevalece sobre Producto, luego Categoría y finalmente Global.",
      },
    ],
    procedures: [
      {
        id: "proc-mayorista-crear",
        title: "Configurar una escala de precio por volumen",
        goal: "Aplicar descuento por cantidad cuidando el margen sobre costo WAC.",
        requiresWrite: true,
        steps: [
          "Abre /admin/mayorista/nuevo y elige alcance (Variante, Producto, Categoría o Global).",
          "Indica el SKU o slug destino, cantidad mínima y precio unitario en pesos COP.",
          "Guarda con step-up MFA; los carritos activos recalcularán el ahorro automáticamente.",
        ],
        expected: "Al alcanzar la cantidad mínima en tienda se refleja la tarifa mayorista exacta.",
      },
    ],
    cautions: ["Valida siempre el margen frente al costo WAC antes de publicar escalas agresivas."],
    dontTouch: ["No dupliques alcance, referencia y cantidad mínima en escalas activas."],
    checklist: [
      "Verifica la precedencia contra otras escalas del mismo producto.",
      "Comprueba el ahorro resultante en el carrito de prueba.",
    ],
    faqs: [
      {
        question: "¿Qué ocurre con carritos abiertos si archivo una escala?",
        answer:
          "Los carritos recalculan sus totales al instante dejando de aplicar la escala archivada.",
      },
    ],
    relatedModuleIds: ["mod-cupones", "mod-paquetes", "mod-b2b"],
    relatedPlaybookIds: ["flujo-promociones-y-venta-asistida"],
    keywords: ["mayorista", "escalas", "volumen", "tarifas", "precios"],
  },
  {
    id: "mod-paquetes",
    route: "/admin/paquetes",
    title: "Paquetes y bundles",
    groupId: "promociones",
    groupTitle: "Promociones",
    area: "comercial",
    readPermission: "pricing:read",
    writePermission: "pricing:write",
    requiresStepUpMfa: true,
    summary:
      "Combos de productos con precio especial o descuento entero protegido en carritos activos.",
    purpose:
      "Permite ofrecer kits comerciales (ej. equipo + accesorios) validando stock de todos los componentes y protegiendo carritos en curso.",
    whenToUse: [
      "Para armar combos promocionales (/admin/paquetes/nuevo) o ajustar su vigencia (/admin/paquetes/[id]).",
    ],
    concepts: [
      {
        term: "Protección de composición",
        definition:
          "Regla que impide alterar los SKUs de un paquete que ya está en carritos activos; exige archivarlo y crear una nueva versión.",
      },
    ],
    procedures: [
      {
        id: "proc-paquetes-crear",
        title: "Crear un paquete promocional de múltiples SKU",
        goal: "Publicar un combo consistente con todos sus componentes validados.",
        requiresWrite: true,
        steps: [
          "Abre /admin/paquetes/nuevo y define slug, nombre, descripción y estado.",
          "Lista los componentes usando una línea por ítem en formato SKU | cantidad.",
          "Configura precio base y descuento entero (nunca mayor al precio base) y guarda con MFA.",
        ],
        expected:
          "El paquete aparece en la PDP de sus productos y añade todos sus componentes al carrito.",
      },
    ],
    cautions: ["Si dejas el precio base vacío, el descuento del paquete debe ser 0."],
    dontTouch: [
      "No intentes modificar componentes de un paquete presente en carritos activos; archívalo y crea uno nuevo.",
    ],
    checklist: [
      "Confirma que todos los SKUs componentes tengan stock disponible.",
      "Valida que precio base ≥ descuento antes de guardar.",
    ],
    faqs: [
      {
        question: "¿Cómo se descuenta el stock de un paquete?",
        answer: "Por cada unidad de sus SKUs componentes al reservar y confirmar el pedido.",
      },
    ],
    relatedModuleIds: ["mod-cupones", "mod-mayorista", "mod-catalogo"],
    relatedPlaybookIds: ["flujo-promociones-y-venta-asistida"],
    keywords: ["paquetes", "bundles", "combos", "kits", "promociones"],
  },
  {
    id: "mod-fidelizacion",
    route: "/admin/fidelizacion",
    title: "Fidelización",
    groupId: "promociones",
    groupTitle: "Promociones",
    area: "clientes",
    readPermission: "crm:read",
    writePermission: null,
    requiresStepUpMfa: false,
    summary: "Libro inmutable de puntos de lealtad y atribuciones verificables de referidos.",
    purpose:
      "Permite auditar el otorgamiento y reversión de puntos por compras/devoluciones y verificar la calificación antifraude de referidos.",
    whenToUse: [
      "Para confirmar saldos y movimientos de puntos ante consultas de clientes.",
      "Para auditar referidos calificados, rechazados o revertidos.",
    ],
    concepts: [
      {
        term: "Libro append-only de puntos",
        definition:
          "Registro inmutable donde los pagos otorgan puntos y las anulaciones o devoluciones agregan movimientos de reverso.",
      },
    ],
    procedures: [
      {
        id: "proc-fidelizacion-auditar",
        title: "Auditar movimientos de puntos y referidos",
        goal: "Verificar la trazabilidad exacta de beneficios sin exponer correos sin máscara.",
        steps: [
          "Revisa los KPIs superiores de puntos vigentes, cuentas con saldo y referidos calificados.",
          "Alterna entre las pestañas Movimientos y Referidos para inspeccionar órdenes y motivos de rechazo.",
          "Si buscas carritos abandonados, usa el botón superior hacia /admin/carritos-abandonados.",
        ],
        expected:
          "Confirmas si un referido calificó o fue bloqueado por autorreferido o segunda compra.",
      },
    ],
    cautions: ["Solo la primera compra pagada elegible califica para recompensa de referido."],
    dontTouch: ["Los registros del libro de lealtad son inmutables por diseño contable."],
    checklist: [
      "Verifica reversiones de puntos tras reembolsos completados.",
      "Comprueba que no existan autorreferidos activos.",
    ],
    faqs: [
      {
        question: "¿Dónde veo ahora los carritos abandonados?",
        answer: "Tienen su módulo dedicado en /admin/carritos-abandonados dentro de Marketing.",
      },
    ],
    relatedModuleIds: ["mod-carritos-abandonados", "mod-crm", "mod-segmentos"],
    relatedPlaybookIds: ["flujo-crm-fidelizacion-y-recuperacion"],
    keywords: ["fidelizacion", "puntos", "lealtad", "referidos", "beneficios"],
  },
  {
    id: "mod-newsletter",
    route: "/admin/newsletter",
    title: "Suscriptores",
    groupId: "marketing",
    groupTitle: "Marketing",
    area: "clientes",
    readPermission: "crm:read",
    writePermission: "crm:write",
    requiresStepUpMfa: true,
    summary: "Suscriptores del boletín, evidencia de consentimiento Ley 1581 y bajas RFC 8058.",
    purpose:
      "Administra la base de suscriptores del boletín asegurando prueba criptográfica de consentimiento y respeto estricto de bajas en 1 clic.",
    whenToUse: [
      "Para consultar suscriptores activos o dados de baja y su evidencia de consentimiento.",
      "Para tramitar manualmente una solicitud de baja recibida por soporte.",
    ],
    concepts: [
      {
        term: "Baja RFC 8058",
        definition:
          "Mecanismo estándar de desuscripción en un clic que registra supresión duradera sin volver a enviar campañas.",
      },
    ],
    procedures: [
      {
        id: "proc-newsletter-baja",
        title: "Tramitar una baja manual de boletín",
        goal: "Respetar de inmediato la revocación de consentimiento del cliente.",
        requiresWrite: true,
        steps: [
          "Ubica el registro en /admin/newsletter y revisa su estado de consentimiento.",
          "Ejecuta la baja administrativa con MFA vigente.",
          "Confirma que el estado cambie a dado de baja y quede reflejado en la pestaña de bajas.",
        ],
        expected: "El correo queda excluido automáticamente de futuros envíos promocionales.",
      },
    ],
    cautions: ["Los correos y nombres se entregan enmascarados desde el servidor."],
    dontTouch: [
      "Jamás reactives manualmente a un suscriptor que revocó consentimiento sin nuevo opt-in del titular.",
    ],
    checklist: [
      "Verifica consentimiento activo antes de activar campañas.",
      "Atiende solicitudes manuales de baja el mismo día.",
    ],
    faqs: [
      {
        question: "¿Una baja de boletín impide enviar correos de factura o pedido?",
        answer: "No. Los correos estrictamente transaccionales siguen funcionando normalmente.",
      },
    ],
    relatedModuleIds: ["mod-segmentos", "mod-lifecycle", "mod-comunicaciones"],
    relatedPlaybookIds: ["flujo-crm-fidelizacion-y-recuperacion"],
    keywords: ["newsletter", "suscriptores", "boletin", "consentimiento", "bajas"],
  },
  {
    id: "mod-segmentos",
    route: "/admin/segmentos",
    title: "Segmentos",
    groupId: "marketing",
    groupTitle: "Marketing",
    area: "clientes",
    readPermission: "crm:read",
    writePermission: "crm:write",
    requiresStepUpMfa: true,
    summary: "Segmentación auditable por métricas RFM con evidencia de consentimiento.",
    purpose:
      "Crea audiencias precisas basadas en recencia, frecuencia y gasto neto (COP) con membresías append-only y baja automática al revocar permiso.",
    whenToUse: [
      "Para construir audiencias antes de activar recorridos de ciclo de vida.",
      "Para auditar cuántos clientes elegibles pertenecen a cada cohorte.",
    ],
    concepts: [
      {
        term: "Definición congelada",
        definition:
          "Al pasar un segmento a estado ACTIVE, sus criterios quedan congelados para preservar la trazabilidad histórica.",
      },
    ],
    procedures: [
      {
        id: "proc-segmentos-crear",
        title: "Crear y activar un segmento auditable",
        goal: "Definir umbrales enteros exactos y probar membresía antes de activar.",
        requiresWrite: true,
        steps: [
          "En /admin/segmentos abre la pestaña Nuevo segmento y configura umbrales RFM en pesos COP.",
          "Guarda primero en borrador para validar conteo y criterios.",
          "Activa el segmento con MFA reciente cuando los filtros estén confirmados.",
        ],
        expected: "El segmento alimenta recorridos en /admin/lifecycle respetando consentimiento.",
      },
    ],
    cautions: [
      "Al revocar consentimiento, el cliente sale automáticamente del segmento y se cancelan envíos pendientes.",
    ],
    dontTouch: [
      "No actives segmentos sin verificar primero en borrador que los umbrales monetarios sean correctos.",
    ],
    checklist: [
      "Revisa umbrales en pesos COP (sin puntos ni centavos) antes de guardar.",
      "Confirma que el segmento en borrador arroje la audiencia esperada antes de activarlo.",
    ],
    faqs: [
      {
        question: "¿Puedo editar los filtros de un segmento ya ACTIVE?",
        answer:
          "No. Los criterios se congelan al activarse para garantizar auditoría; crea una nueva versión si necesitas cambiar reglas.",
      },
    ],
    relatedModuleIds: ["mod-lifecycle", "mod-analitica-rfm", "mod-crm"],
    relatedPlaybookIds: ["flujo-crm-fidelizacion-y-recuperacion"],
    keywords: ["segmentos", "audiencias", "rfm", "consentimiento", "marketing"],
  },
  {
    id: "mod-lifecycle",
    route: "/admin/lifecycle",
    title: "Ciclo de vida",
    groupId: "marketing",
    groupTitle: "Marketing",
    area: "clientes",
    readPermission: "crm:read",
    writePermission: "crm:write",
    requiresStepUpMfa: true,
    summary: "Recorridos automatizados (Journeys) disparados por segmento con mensajes sellados.",
    purpose:
      "Orquesta secuencias de correo basadas en eventos de segmento con pausas seguras, variables validadas y outbox 0-PII.",
    whenToUse: [
      "Para diseñar secuencias de bienvenida, recompra o reactivación asociadas a un segmento activo.",
      "Para pausar temporalmente envíos ante incidentes operativos.",
    ],
    concepts: [
      {
        term: "Pausa segura",
        definition:
          "Difiere el despacho de mensajes programados sin marcarlos como fallidos ni perder la inscripción.",
      },
    ],
    procedures: [
      {
        id: "proc-lifecycle-crear",
        title: "Configurar y activar un recorrido automatizado",
        goal: "Lanzar mensajes automatizados con variables válidas y consentimiento verificado.",
        requiresWrite: true,
        steps: [
          "En /admin/lifecycle selecciona el segmento origen y agrega los pasos con espera en horas.",
          "Usa únicamente variables permitidas mediante el asistente de inserción.",
          "Activa o pausa el recorrido con MFA reciente según el calendario comercial.",
        ],
        expected: "Cada enrolamiento despacha mensajes respetando supresiones y consentimiento.",
      },
    ],
    cautions: ["El outbox de lifecycle nunca transporta PII en claro."],
    dontTouch: [
      "No incluyas tokens o variables no soportadas por la plantilla; el servidor rechazará el paso.",
    ],
    checklist: [
      "Verifica que el segmento origen esté en estado ACTIVE.",
      "Usa el botón Pausa ante cualquier ajuste masivo de inventario o precios.",
    ],
    faqs: [
      {
        question: "¿Qué pasa si un cliente se da de baja en medio de un recorrido?",
        answer: "Sus mensajes pendientes se cancelan automáticamente antes de encolarse.",
      },
    ],
    relatedModuleIds: ["mod-segmentos", "mod-comunicaciones", "mod-carritos-abandonados"],
    relatedPlaybookIds: ["flujo-crm-fidelizacion-y-recuperacion"],
    keywords: ["lifecycle", "journeys", "ciclo de vida", "automatizacion", "correos"],
  },
  {
    id: "mod-carritos-abandonados",
    route: "/admin/carritos-abandonados",
    title: "Carritos abandonados",
    groupId: "marketing",
    groupTitle: "Marketing",
    area: "clientes",
    readPermission: "crm:read",
    writePermission: null,
    requiresStepUpMfa: false,
    summary: "Monitoreo de carritos detectados, recordatorios consentidos y tasa de recuperación.",
    purpose:
      "Mide cuántos carritos inactivos se recuperaron, cuántos recordatorios se enviaron y por qué algunos se detuvieron (sin consentimiento, suprimido o vencido).",
    whenToUse: [
      "Para revisar efectividad de recuperación de checkout y detectar bloqueos por consentimiento.",
    ],
    concepts: [
      {
        term: "Doble validación de recordatorio",
        definition:
          "Antes de encolar y antes de entregar al proveedor se revalida actividad del carrito, consentimiento Ley 1581 y supresión RFC 8058.",
      },
    ],
    procedures: [
      {
        id: "proc-carritos-revisar",
        title: "Analizar el embudo de recuperación de carritos",
        goal: "Detectar oportunidades de mejora en checkout y recordatorios.",
        steps: [
          "Consulta los KPIs de detectados, recuperados y vencidos en /admin/carritos-abandonados.",
          "Inspecciona el último resultado de cada carrito (Encolado, Sin autorización comercial vigente, Suprimido).",
          "Coordina ajustes de mensajes con /admin/comunicaciones si el envío está activo.",
        ],
        expected: "Visibilidad clara de recuperación sin vulnerar consentimientos.",
      },
    ],
    cautions: ["Nunca se envían recordatorios a contactos sin autorización comercial vigente."],
    dontTouch: [
      "No intentes contactar manualmente por correo promocional a carritos marcados como Suprimido o Sin autorización.",
    ],
    checklist: [
      "Revisa la proporción entre carritos detectados y recuperados.",
      "Verifica motivos de bloqueo antes de escalar a soporte técnico.",
    ],
    faqs: [
      {
        question: "¿Por qué un carrito aparece como Sin autorización comercial vigente?",
        answer:
          "Porque el cliente no otorgó consentimiento de marketing o lo revocó, y el sistema bloquea el recordatorio por Ley 1581.",
      },
    ],
    relatedModuleIds: ["mod-fidelizacion", "mod-lifecycle", "mod-comunicaciones"],
    relatedPlaybookIds: ["flujo-crm-fidelizacion-y-recuperacion"],
    keywords: ["carritos abandonados", "recuperacion", "recordatorios", "checkout"],
  },
  {
    id: "mod-comunicaciones",
    route: "/admin/comunicaciones",
    title: "Comunicaciones",
    groupId: "marketing",
    groupTitle: "Marketing",
    area: "finanzas",
    readPermission: "communications:read",
    writePermission: "communications:write",
    requiresStepUpMfa: true,
    summary:
      "Plantillas transaccionales de correo, vista previa segura, eventos Svix/Resend y bajas.",
    purpose:
      "Permite personalizar textos de correos transaccionales con variables estrictas y monitorear entregas, rebotes y quejas de Resend/Svix.",
    whenToUse: [
      "Para editar asuntos o cuerpos de plantillas transaccionales con vista previa segura.",
      "Para investigar si un correo de pedido o recibo rebotó o quedó suprimido.",
    ],
    concepts: [
      {
        term: "Contenido sellado al encolar",
        definition:
          "Cada correo transaccional congela su texto final al momento de encolarse para auditoría exacta.",
      },
    ],
    procedures: [
      {
        id: "proc-comunicaciones-plantilla",
        title: "Crear borrador y publicar override de plantilla",
        goal: "Personalizar correos transaccionales sin romper variables ni diseño.",
        requiresWrite: true,
        steps: [
          "Selecciona la plantilla en /admin/comunicaciones y guarda primero un borrador.",
          "Inserta únicamente variables permitidas para esa clave de plantilla y revisa la vista previa.",
          "Publica el cambio con MFA reciente tras confirmar que no hay errores de formato.",
        ],
        expected:
          "Los nuevos correos usan el texto actualizado conservando historial de versiones.",
      },
    ],
    cautions: [
      "Nunca se permite HTML arbitrario inseguro; el servidor valida y sanea cada variable.",
    ],
    dontTouch: ["No borres ni fuerces envíos a direcciones suprimidas por rebote duro o queja."],
    checklist: [
      "Valida siempre la vista previa antes de publicar un override.",
      "Revisa la pestaña Eventos de correo ante reportes de no recepción.",
    ],
    faqs: [
      {
        question: "¿Un borrador afecta los correos que salen hoy?",
        answer: "No. Solo las versiones publicadas reemplazan la plantilla activa.",
      },
    ],
    relatedModuleIds: ["mod-newsletter", "mod-lifecycle", "mod-integraciones"],
    relatedPlaybookIds: ["flujo-crm-fidelizacion-y-recuperacion"],
    keywords: ["comunicaciones", "correos", "plantillas", "resend", "svix", "emails"],
  },
  {
    id: "mod-logistica",
    route: "/admin/logistica",
    title: "Logística y envíos",
    groupId: "logistica",
    groupTitle: "Logística y canales",
    area: "pedidos",
    readPermission: "fulfillment:read",
    writePermission: "fulfillment:write",
    requiresStepUpMfa: true,
    summary:
      "Alistamiento, empaque multi-bulto, guías Aveonline, Serial/IMEI y zonas de entrega Bogotá.",
    purpose:
      "Coordina la operación física de bodega: preparación de paquetes, asignación de seriales, emisión idempotente de guías y cobertura local DANE.",
    whenToUse: [
      "Para alistar pedidos pagados, asignar seriales/IMEI y emitir guías de transporte.",
      "Para crear o actualizar zonas de entrega propia en Bogotá con horarios y tarifas exactas.",
    ],
    concepts: [
      {
        term: "Conciliación ante timeout incierto",
        definition:
          "Cuando una transportadora no responde a tiempo, el envío queda en estado incierto para conciliar antes de reintentar y evitar guías duplicadas.",
      },
      {
        term: "Serial inmutable al despachar",
        definition:
          "Una vez el envío pasa a SHIPPED, el Serial/IMEI asignado queda bloqueado en kardex para trazabilidad de garantía.",
      },
    ],
    procedures: [
      {
        id: "proc-logistica-despachar",
        title: "Alistar, empacar y emitir guía sin duplicados",
        goal: "Despachar pedidos con peso, dimensiones y seriales exactos.",
        requiresWrite: true,
        steps: [
          "Inicia el alistamiento desde /admin/logistica verificando pago confirmado o COD habilitado.",
          "Asigna los seriales/IMEI exactos de la bodega correspondiente si el SKU lo exige.",
          "Configura bultos con peso y dimensiones reales y emite la guía con MFA vigente.",
        ],
        expected: "El pedido recibe número de guía y notifica seguimiento al comprador.",
      },
    ],
    cautions: [
      "Solo SUPERADMIN, Gerencia de Operaciones y Gerencia de Tienda pueden administrar zonas de entrega local.",
    ],
    dontTouch: [
      "Nunca reintentes emitir una segunda guía si la primera está en estado UNCERTAIN; concilia primero.",
    ],
    checklist: [
      "Verifica bodega y Serial/IMEI antes de marcar SHIPPED.",
      "Revisa dimensiones y peso por bulto para evitar sobrecostos de transportadora.",
    ],
    faqs: [
      {
        question: "¿Qué pasa si un pedido tiene varios bultos?",
        answer:
          "Puedes dividir las unidades en múltiples bultos declarando peso y medidas independientes antes de emitir guías.",
      },
    ],
    relatedModuleIds: ["mod-pedidos", "mod-inventario", "mod-garantias"],
    relatedPlaybookIds: ["flujo-pedido-pago-y-despacho-serial"],
    keywords: ["logistica", "envios", "guias", "seriales", "imei", "aveonline", "flex", "bodega"],
  },
  {
    id: "mod-canales",
    route: "/admin/canales",
    title: "Mercado Libre MCO",
    groupId: "logistica",
    groupTitle: "Logística y canales",
    area: "finanzas",
    readPermission: "integrations:read",
    writePermission: "integrations:write",
    requiresStepUpMfa: true,
    summary:
      "Cuentas OAuth Mercado Libre MCO, publicaciones, precios sin zona muerta y sincronización.",
    purpose:
      "Conecta el catálogo e inventario local con Mercado Libre Colombia calculando comisiones reales, evitando la zona muerta de $60.000 COP y conciliando órdenes externas.",
    whenToUse: [
      "Para vincular o reconectar cuentas OAuth de Mercado Libre MCO (Anillo 1).",
      "Para supervisar publicaciones, fórmula de precios, sincronizaciones y ledger del canal.",
    ],
    concepts: [
      {
        term: "Zona muerta de $60.000 COP",
        definition:
          "Rango de precio en Mercado Libre Colombia donde el cargo de envío obligatorio reduce el neto por debajo de un precio inferior.",
      },
    ],
    procedures: [
      {
        id: "proc-canales-conciliar",
        title: "Revisar alertas de sincronización y conciliar publicaciones",
        goal: "Mantener precios y stock alineados sin duplicar ofertas ni vender sin existencia.",
        requiresWrite: true,
        steps: [
          "Revisa primero si alguna cuenta muestra estado REAUTH_REQUIRED.",
          "Inspecciona publicaciones en RECONCILE_REQUIRED y valida la fórmula de precio neto en COP.",
          "Ejecuta conciliación controlada con MFA reciente antes de republicar.",
        ],
        expected: "El canal sincroniza stock y órdenes externas de forma determinista.",
      },
    ],
    cautions: [
      "Las mutaciones OAuth y vinculaciones están restringidas al Anillo 1 con step-up MFA.",
    ],
    dontTouch: [
      "No fuerces reintentos manuales sobre jobs inciertos sin revisar el estado del proveedor.",
    ],
    checklist: [
      "Verifica estado OAuth y frescura de tokens antes de lanzar cambios masivos.",
      "Comprueba margen neto después de comisión y envío antes de publicar ofertas.",
    ],
    faqs: [
      {
        question: "¿Qué pasa si una orden de Mercado Libre llega sin stock local?",
        answer:
          "Queda marcada en REVIEW_REQUIRED y genera una notificación operativa crítica para conciliación.",
      },
    ],
    relatedModuleIds: ["mod-integraciones", "mod-catalogo", "mod-inventario"],
    relatedPlaybookIds: ["flujo-finanzas-uvt-y-facturacion-dian"],
    keywords: ["mercado libre", "meli", "mco", "canales", "omnicanal", "publicaciones"],
  },
  {
    id: "mod-finanzas",
    route: "/admin/finanzas",
    title: "Resumen y UVT",
    groupId: "finanzas",
    groupTitle: "Finanzas y fiscal",
    area: "finanzas",
    readPermission: "finance:read",
    writePermission: null,
    requiresStepUpMfa: true,
    summary:
      "Ingresos netos, costo WAC, margen real, vigilancia 3.500 UVT y exportación CSV auditada.",
    purpose:
      "Consolida el desempeño financiero real en pesos COP enteros (descontando anulaciones y reembolsos ejecutados) y vigila el umbral fiscal de 3.500 UVT.",
    whenToUse: [
      "Para revisar ingresos netos, costo promedio WAC y margen por periodo.",
      "Para monitorear el consumo anual frente a 3.500 UVT y exportar soporte contable CSV.",
    ],
    concepts: [
      {
        term: "Vigilancia 3.500 UVT",
        definition:
          "Seguimiento diario acumulado del régimen NO_RESPONSABLE_IVA frente al tope legal de ingresos brutos/netos anuales.",
      },
      {
        term: "Exportación CSV segura",
        definition:
          "Archivo descargable con neutralización automática contra inyección de fórmulas y verificación de MFA reciente.",
      },
    ],
    procedures: [
      {
        id: "proc-finanzas-exportar",
        title: "Revisar margen neto y exportar reporte contable",
        goal: "Obtener cifras exactas al centavo en COP con respaldo auditable.",
        steps: [
          "Selecciona el rango de fechas en /admin/finanzas y valida ingresos netos, WAC y margen.",
          "Revisa la barra de consumo UVT (preventivo 80 % y límite 100 %).",
          "Pulsa Exportar CSV con step-up MFA vigente cuando necesites respaldo contable.",
        ],
        expected: "Descargas un CSV exacto que coincide con el libro de capturas y reembolsos.",
      },
    ],
    cautions: [
      "Los reembolsos solo se descuentan del ingreso neto cuando alcanzan estado ejecutado.",
    ],
    dontTouch: [
      "No alteres manualmente el archivo CSV exportado si será usado como soporte de conciliación.",
    ],
    checklist: [
      "Revisa la alerta UVT al menos una vez por semana.",
      "Confirma que el rango de fechas esté expresado en hora Bogotá.",
    ],
    faqs: [
      {
        question: "¿Por qué la exportación CSV pide MFA reciente si el módulo es de consulta?",
        answer:
          "Porque extrae reportes financieros masivos y exige verificación TOTP reciente por seguridad.",
      },
    ],
    relatedModuleIds: ["mod-pagos", "mod-facturacion", "mod-analitica-rfm"],
    relatedPlaybookIds: ["flujo-finanzas-uvt-y-facturacion-dian"],
    keywords: ["finanzas", "uvt", "margen", "wac", "ingresos", "csv", "contabilidad"],
  },
  {
    id: "mod-pagos",
    route: "/admin/pagos",
    title: "Pagos y COD",
    groupId: "finanzas",
    groupTitle: "Finanzas y fiscal",
    area: "finanzas",
    readPermission: "payments:read",
    writePermission: "payments:write",
    requiresStepUpMfa: true,
    summary:
      "Wompi, confirmación de transferencias, conciliación COD, saldo a favor y bloqueos antifraude.",
    purpose:
      "Gestiona toda la operativa de recaudo manual y automático, remesas contraentrega, devoluciones y bloqueos de identidades de riesgo.",
    whenToUse: [
      "Para confirmar transferencias bancarias tras validar referencia exacta en extracto.",
      "Para conciliar remesas contraentrega (COD), gestionar saldo a favor o bloquear identidades fraudulentas.",
    ],
    concepts: [
      {
        term: "Conciliación COD",
        definition:
          "Cruce entre el efectivo recaudado por la transportadora y el valor exacto del pedido para detectar discrepancias.",
      },
    ],
    procedures: [
      {
        id: "proc-pagos-confirmar-transferencia",
        title: "Confirmar una transferencia bancaria manual",
        goal: "Acreditar el pago solo cuando el ingreso esté verificado en banco.",
        requiresWrite: true,
        steps: [
          "Filtra pagos pendientes en /admin/pagos y valida el valor exacto en tu extracto bancario.",
          "Ingresa la referencia externa bancaria exacta (6 a 120 caracteres).",
          "Confirma con step-up MFA vigente para pasar el pedido a PAID y habilitar despacho.",
        ],
        expected:
          "El libro contable registra la captura y la Bandeja de hoy habilita el alistamiento.",
      },
    ],
    cautions: [
      "Soporte y Gerencia de Tienda ven pagos en lectura; solo Anillo 1 y Finanzas ejecutan confirmaciones.",
    ],
    dontTouch: [
      "Jamás confirmes una transferencia solo con una captura de pantalla sin verificar el abono real.",
    ],
    checklist: [
      "Coteja monto exacto en COP y referencia bancaria antes de confirmar.",
      "Concilia discrepancias COD antes de cerrar la remesa.",
    ],
    faqs: [
      {
        question: "¿Qué es un pago tardío de Wompi?",
        answer:
          "Un webhook aprobado sobre un intento vencido o pedido cancelado que exige conciliación humana antes de capturar.",
      },
    ],
    relatedModuleIds: ["mod-pedidos", "mod-finanzas", "mod-facturacion"],
    relatedPlaybookIds: [
      "flujo-pedido-pago-y-despacho-serial",
      "flujo-finanzas-uvt-y-facturacion-dian",
    ],
    keywords: ["pagos", "wompi", "cod", "contraentrega", "transferencia", "credito", "bloqueos"],
  },
  {
    id: "mod-facturacion",
    route: "/admin/facturacion",
    title: "Facturación DIAN",
    groupId: "finanzas",
    groupTitle: "Finanzas y fiscal",
    area: "finanzas",
    readPermission: "invoices:read",
    writePermission: "invoices:write",
    requiresStepUpMfa: true,
    summary: "Emisión UBL 2.1, CUFE/CUDE, notas crédito y descarga autenticada de XML/PDF.",
    purpose:
      "Administra los documentos electrónicos fiscales y sus notas crédito asegurando idempotencia, conciliación de estados inciertos y descarga protegida por MFA.",
    whenToUse: [
      "Para supervisar emisión de facturas electrónicas y notas crédito tras reembolsos.",
      "Para descargar XML/PDF fiscales con validación de MFA reciente.",
    ],
    concepts: [
      {
        term: "Estado UNCERTAIN fiscal",
        definition:
          "Documento cuya transmisión al proveedor tecnológico terminó sin confirmación definitiva; exige conciliación antes de reemitir.",
      },
    ],
    procedures: [
      {
        id: "proc-facturacion-conciliar",
        title: "Conciliar documentos inciertos y emitir notas crédito",
        goal: "Evitar numeración duplicada ante la DIAN.",
        requiresWrite: true,
        steps: [
          "Revisa documentos pendientes o en estado UNCERTAIN en /admin/facturacion.",
          "Ejecuta conciliación antes de intentar una nueva transmisión.",
          "Usa MFA reciente tanto para emitir como para descargar archivos XML/PDF.",
        ],
        expected: "Cada pedido facturable conserva su CUFE/CUDE único sin duplicados.",
      },
    ],
    cautions: ["Solo Anillo 1 y Analista Financiero tienen permiso invoices:write."],
    dontTouch: [
      "Nunca reemitas una factura en estado UNCERTAIN sin conciliar primero con el proveedor.",
    ],
    checklist: [
      "Verifica régimen tributario vigente en /admin/configuracion.",
      "Confirma que el documento del cliente (CC/NIT) esté validado.",
    ],
    faqs: [
      {
        question: "¿Por qué la descarga de XML/PDF exige MFA reciente?",
        answer:
          "Los documentos fiscales contienen información tributaria sensible y validan MFA en cada petición.",
      },
    ],
    relatedModuleIds: ["mod-finanzas", "mod-pedidos", "mod-configuracion"],
    relatedPlaybookIds: ["flujo-finanzas-uvt-y-facturacion-dian"],
    keywords: ["facturacion", "dian", "ubl", "cufe", "notas credito", "xml", "pdf"],
  },
  {
    id: "mod-analitica-rfm",
    route: "/admin/analitica-rfm",
    title: "Analítica RFM",
    groupId: "finanzas",
    groupTitle: "Finanzas y fiscal",
    area: "finanzas",
    readPermission: "finance:read",
    writePermission: null,
    requiresStepUpMfa: false,
    summary: "Cohortes de recencia, frecuencia pagada y valor financiero neto (LTV) en COP.",
    purpose:
      "Clasifica la base de clientes (Campeones, Leales, En riesgo, Prospectos) usando únicamente capturas reales netas de anulaciones y reembolsos.",
    whenToUse: [
      "Para identificar clientes de alto valor o cohortes en riesgo de abandono.",
      "Para definir umbrales reales antes de crear segmentos en Marketing.",
    ],
    concepts: [
      {
        term: "LTV financiero neto",
        definition:
          "Valor total capturado del cliente en pesos COP enteros descontando anulaciones y reembolsos ejecutados.",
      },
    ],
    procedures: [
      {
        id: "proc-rfm-analizar",
        title: "Filtrar cohortes RFM y contrastar LTV",
        goal: "Detectar oportunidades de retención basadas en datos reales de caja.",
        steps: [
          "Filtra por clase RFM en /admin/analitica-rfm (ej. Campeones o En riesgo).",
          "Analiza recencia en días, frecuencia pagada y LTV neto por cliente enmascarado.",
          "Comparte los umbrales detectados con Marketing para crear segmentos en /admin/segmentos.",
        ],
        expected: "Decisiones de retención basadas en ingresos reales y no en pedidos cancelados.",
      },
    ],
    cautions: ["Una captura 100 % anulada mantiene al cliente como Prospecto con frecuencia 0."],
    dontTouch: ["No compares LTV contra ingresos brutos sin descontar reembolsos."],
    checklist: [
      "Revisa la distribución entre Campeones y En riesgo cada mes.",
      "Contrasta variaciones abruptas con el reporte de devoluciones.",
    ],
    faqs: [
      {
        question: "¿Los reembolsos solicitados pero aún no ejecutados reducen el LTV?",
        answer:
          "No. Solo los reembolsos ejecutados y anulaciones efectivas reducen el LTV financiero neto.",
      },
    ],
    relatedModuleIds: ["mod-finanzas", "mod-segmentos", "mod-crm"],
    relatedPlaybookIds: [
      "flujo-finanzas-uvt-y-facturacion-dian",
      "flujo-crm-fidelizacion-y-recuperacion",
    ],
    keywords: ["rfm", "ltv", "analitica", "cohortes", "valor cliente"],
  },
  {
    id: "mod-paginas",
    route: "/admin/paginas",
    title: "Páginas CMS",
    groupId: "contenido",
    groupTitle: "Contenido",
    area: "sistema",
    readPermission: "content:read",
    writePermission: "content:write",
    requiresStepUpMfa: true,
    summary:
      "Páginas editoriales por bloques, versiones inmutables, programación y modo edición en tienda.",
    purpose:
      "Crea y publica páginas del storefront (/pagina/[slug]) con bloques estructurados, tokens vivos ({{whatsapp}}, {{correo}}) e historial inmutable de versiones.",
    whenToUse: [
      "Para crear landings, páginas institucionales (/admin/paginas/nuevo) o editar bloques (/admin/paginas/[id]).",
      "Para activar el Modo edición en tienda (opt-in con aal2) y saltar visualmente al bloque exacto.",
    ],
    concepts: [
      {
        term: "Tokens vivos del CMS",
        definition:
          "Marcadores como {{store.name}}, {{whatsapp}}, {{correo}} o {{promesa_entrega}} que se resuelven desde StoreSettings sin reescribir páginas.",
      },
      {
        term: "Modo edición en tienda",
        definition:
          "Barra flotante opt-in solo para operadores con aal2 + content:write que resalta zonas [data-cms-key] sin afectar la caché pública.",
      },
    ],
    procedures: [
      {
        id: "proc-paginas-publicar",
        title: "Crear o actualizar una página CMS y publicarla",
        goal: "Publicar contenido validado con historial de versiones intacto.",
        requiresWrite: true,
        steps: [
          "Crea la página en /admin/paginas/nuevo o abre una existente en /admin/paginas/[id].",
          "Edita el bloque usando el asistente de tokens y guarda para crear una versión inmutable en borrador.",
          "Publica la versión (o prográmala en hora Bogotá) y luego publica la página con MFA reciente.",
        ],
        expected: "La página queda visible en /pagina/[slug] e invalida caché, SEO y sitemap.",
      },
    ],
    cautions: [
      "Si modificas textos legales o de privacidad, recuerda coordinar la actualización de privacyPolicyVersion en /admin/configuracion.",
    ],
    dontTouch: ["No pegues HTML crudo en campos JSON; el servidor lo bloqueará por seguridad XSS."],
    checklist: [
      "Usa tokens canónicos en lugar de escribir teléfonos o correos fijos.",
      "Verifica que exista al menos un bloque visible publicado antes de publicar la página.",
    ],
    faqs: [
      {
        question: "¿El Modo edición en tienda muestra borradores a los clientes normales?",
        answer:
          "Jamás. Es una cookie firmada personal que exige sesión aal2 + content:write y deja intacta la caché anónima.",
      },
    ],
    relatedModuleIds: ["mod-medios", "mod-redirecciones", "mod-configuracion"],
    relatedPlaybookIds: ["flujo-cms-live-edit-y-privacidad"],
    keywords: ["paginas", "cms", "bloques", "editorial", "live edit", "tokens"],
  },
  {
    id: "mod-medios",
    route: "/admin/medios",
    title: "Mediateca",
    groupId: "contenido",
    groupTitle: "Contenido",
    area: "sistema",
    readPermission: "content:read",
    writePermission: "content:write",
    requiresStepUpMfa: true,
    summary:
      "Activos editoriales en Cloudflare R2 validados por sharp-safe y deduplicados por SHA-256.",
    purpose:
      "Almacena imágenes editoriales limpias (sin EXIF, convertidas a WebP/AVIF) con texto alternativo obligatorio para accesibilidad WCAG.",
    whenToUse: [
      "Para subir imágenes nuevas que luego referenciarás en bloques HERO o IMAGE del CMS.",
      "Para actualizar textos alternativos o archivar activos sin uso.",
    ],
    concepts: [
      {
        term: "Deduplicación SHA-256",
        definition:
          "Evita subir archivos idénticos repetidos hacia R2 manteniendo un único activo limpio.",
      },
    ],
    procedures: [
      {
        id: "proc-medios-subir",
        title: "Subir y describir un activo en la Mediateca",
        goal: "Incorporar imágenes optimizadas y accesibles para páginas CMS.",
        requiresWrite: true,
        steps: [
          "Abre /admin/medios y redacta un texto alternativo descriptivo (WCAG).",
          "Selecciona una imagen JPEG, PNG, WebP, HEIC o AVIF válida y súbela con MFA reciente.",
          "Copia el identificador del medio para enlazarlo en tus bloques de /admin/paginas.",
        ],
        expected: "El archivo queda optimizado en R2 sin metadatos EXIF.",
      },
    ],
    cautions: ["No puedes archivar un medio referenciado por el historial de versiones del CMS."],
    dontTouch: [
      "No dejes textos alternativos genéricos como 'imagen1' que incumplen accesibilidad WCAG.",
    ],
    checklist: [
      "Escribe un alt text claro que describa el contenido real de la imagen.",
      "Verifica orientación y legibilidad antes de enlazarla en portada.",
    ],
    faqs: [
      {
        question: "¿Por qué no me deja archivar una imagen que ya quité del bloque actual?",
        answer:
          "Porque el CMS conserva versiones históricas inmutables que aún referencian ese activo.",
      },
    ],
    relatedModuleIds: ["mod-paginas", "mod-redirecciones"],
    relatedPlaybookIds: ["flujo-cms-live-edit-y-privacidad"],
    keywords: ["medios", "mediateca", "imagenes", "r2", "webp", "avif", "alt"],
  },
  {
    id: "mod-redirecciones",
    route: "/admin/redirecciones",
    title: "Redirecciones SEO",
    groupId: "contenido",
    groupTitle: "Contenido",
    area: "sistema",
    readPermission: "content:read",
    writePermission: "content:write",
    requiresStepUpMfa: true,
    summary:
      "Grafo auditado de redirecciones 301/302/307/308 sin bucles ni secuestro de rutas reservadas.",
    purpose:
      "Preserva el posicionamiento SEO cuando cambian URLs públicas evitando cadenas infinitas o interferencias con checkout, cuenta, legal o /admin.",
    whenToUse: [
      "Cuando cambias el slug de una página CMS, categoría o producto ya indexado.",
      "Para desactivar o archivar redirecciones temporales de campañas pasadas.",
    ],
    concepts: [
      {
        term: "Rutas reservadas",
        definition:
          "Prefijos críticos (/admin, /checkout, /carrito, /mi-cuenta, /legal, /productos, /comparar) bloqueados como origen de redirección.",
      },
    ],
    procedures: [
      {
        id: "proc-redirecciones-crear",
        title: "Crear una redirección SEO segura",
        goal: "Redirigir tráfico antiguo sin introducir bucles ni saltos innecesarios.",
        requiresWrite: true,
        steps: [
          "Abre /admin/redirecciones y despliega Crear redirección.",
          "Ingresa ruta origen y destino relativas (iniciando en /) y revisa la vista previa de cadena.",
          "Elige código 301/308 (permanente) o 302/307 (temporal) y guarda con MFA reciente.",
        ],
        expected: "La caché pública se invalida atómicamente y la nueva regla aplica de inmediato.",
      },
    ],
    cautions: [
      "El servidor rechaza URLs externas, path traversal (..) y cualquier ciclo directo o indirecto.",
    ],
    dontTouch: ["No encadenes redirecciones largas; apunta siempre al destino final canónico."],
    checklist: [
      "Verifica la vista previa de saltos antes de guardar.",
      "Confirma que el destino devuelva 200 OK en la tienda.",
    ],
    faqs: [
      {
        question: "¿Qué diferencia hay entre 301 y 307?",
        answer:
          "301/308 indican cambio permanente para buscadores; 302/307 se usan para redirecciones temporales.",
      },
    ],
    relatedModuleIds: ["mod-paginas", "mod-medios", "mod-categorias"],
    relatedPlaybookIds: ["flujo-cms-live-edit-y-privacidad"],
    keywords: ["redirecciones", "redirects", "seo", "301", "308", "urls"],
  },
  {
    id: "mod-configuracion",
    route: "/admin/configuracion",
    title: "Configuración",
    groupId: "sistema",
    groupTitle: "Sistema y control",
    area: "sistema",
    readPermission: "settings:read",
    writePermission: "settings:write",
    requiresStepUpMfa: true,
    summary:
      "Parámetros fiscales (UVT/IVA), operación, WhatsApp, barra de anuncios, footer e identidad legal.",
    purpose:
      "Gobierna los valores vivos de la tienda y los tokens legales en PostgreSQL con invalidación instantánea sobre storefront, footer, checkout y políticas.",
    whenToUse: [
      "Para actualizar barra de anuncios, banner promocional, WhatsApp, horarios o medios de pago.",
      "Para actualizar valor UVT anual, régimen tributario o incrementar privacyPolicyVersion.",
    ],
    concepts: [
      {
        term: "privacyPolicyVersion",
        definition:
          "Versión semántica (ej. 1.2.0) que al incrementarse solicita nuevo consentimiento de cookies y privacidad Ley 1581 en la tienda.",
      },
    ],
    procedures: [
      {
        id: "proc-config-actualizar",
        title: "Actualizar parámetros de tienda con propagación viva",
        goal: "Reflejar cambios operativos o legales en toda la tienda en segundos.",
        requiresWrite: true,
        steps: [
          "Navega por las pestañas de /admin/configuracion (Operación, Storefront, WhatsApp y Footer, Identidad legal).",
          "Si modificaste textos de privacidad o cookies, incrementa privacyPolicyVersion.",
          "Guarda con step-up MFA vigente y verifica en la tienda pública que los tokens cambiaron.",
        ],
        expected:
          "Header, footer, banner, PDP y páginas legales reflejan los nuevos valores al instante.",
      },
    ],
    cautions: [
      "FINANCE_ANALYST tiene acceso solo lectura para verificar régimen fiscal y valor UVT.",
    ],
    dontTouch: [
      "No cambies el régimen tributario ni el prefijo de pedidos sin coordinación contable previa.",
    ],
    checklist: [
      "Verifica enlaces locales o HTTPS válidos en barra de anuncios y banner.",
      "Confirma que el número de WhatsApp use formato E.164 (+57...).",
    ],
    faqs: [
      {
        question: "¿Debo reiniciar el servidor al cambiar la barra de anuncios?",
        answer:
          "No. Guardar dispara updateTag automático sobre todas las superficies de la tienda.",
      },
    ],
    relatedModuleIds: ["mod-paginas", "mod-finanzas", "mod-facturacion"],
    relatedPlaybookIds: ["flujo-cms-live-edit-y-privacidad"],
    keywords: ["configuracion", "settings", "uvt", "iva", "whatsapp", "privacidad", "anuncios"],
  },
  {
    id: "mod-integraciones",
    route: "/admin/integraciones",
    title: "Integraciones",
    groupId: "sistema",
    groupTitle: "Sistema y control",
    area: "finanzas",
    readPermission: "integrations:read",
    writePermission: "integrations:write",
    requiresStepUpMfa: true,
    summary: "Bóveda cifrada AES-256-GCM de credenciales, feeds Merchant/Meta y eventos Meta CAPI.",
    purpose:
      "Resguarda y rota secretos de pasarelas, transportadoras, correo, DIAN y canales aislados por ambiente (LOCAL, STG, PRD) sin exponerlos jamás en texto claro.",
    whenToUse: [
      "En Anillo 1, para registrar o rotar credenciales de Wompi, Aveonline, Resend, DIAN, Meta o Mercado Libre.",
      "Para supervisar feeds públicos de catálogo y eventos Meta CAPI con revisión pendiente.",
    ],
    concepts: [
      {
        term: "Aislamiento LOCAL / STG / PRD",
        definition:
          "Cada credencial pertenece a un ambiente único; la plataforma rechaza endpoints de desarrollo en producción.",
      },
    ],
    procedures: [
      {
        id: "proc-integraciones-rotar",
        title: "Rotar una credencial en bóveda sin caída",
        goal: "Reemplazar llaves externas manteniendo auditoría y continuidad de webhooks.",
        requiresWrite: true,
        steps: [
          "Confirma el ambiente correcto (LOCAL, STG o PRD) en /admin/integraciones.",
          "Registra o rota la credencial con MFA reciente (Anillo 1).",
          "Revoca la credencial anterior solo cuando ya no existan envíos o intentos activos pendientes.",
        ],
        expected:
          "El secreto queda cifrado con AES-256-GCM y nunca vuelve a mostrarse en pantalla ni logs.",
      },
    ],
    cautions: [
      "Solo Anillo 1 (SUPERADMIN y Gerente de Operaciones) puede escribir o rotar credenciales.",
    ],
    dontTouch: [
      "Jamás pegues credenciales de PRD dentro de cuentas configuradas como LOCAL o STG.",
    ],
    checklist: [
      "Verifica el ambiente objetivo antes de guardar cada secreto.",
      "Revisa eventos Meta CAPI fallidos o inciertos en la sección inferior.",
    ],
    faqs: [
      {
        question: "¿Se puede consultar un secreto guardado en la bóveda?",
        answer:
          "No. Los secretos se cifran al escribirse y solo el servidor los descifra en memoria durante la llamada autorizada.",
      },
    ],
    relatedModuleIds: ["mod-canales", "mod-pagos", "mod-salud"],
    relatedPlaybookIds: ["flujo-gobierno-mfa-y-recuperacion-dr"],
    keywords: ["integraciones", "boveda", "credenciales", "aes", "wompi", "meta", "capi", "feeds"],
  },
  {
    id: "mod-usuarios",
    route: "/admin/usuarios",
    title: "Usuarios",
    groupId: "sistema",
    groupTitle: "Sistema y control",
    area: "sistema",
    readPermission: "users:read",
    writePermission: "users:write",
    requiresStepUpMfa: true,
    summary:
      "Gestión de operadores, invitaciones, suspensión y asignación de los 8 roles en 3 anillos.",
    purpose:
      "Gobierna el acceso al panel aplicando menor privilegio, separación entre anillos y protección serializada para mantener siempre al menos un SUPERADMIN activo.",
    whenToUse: [
      "En Anillo 1, para invitar nuevos integrantes, cambiar roles o suspender cuentas de inmediato.",
    ],
    concepts: [
      {
        term: "Regla de anillos RBAC",
        definition:
          "Solo SUPERADMIN asigna roles de Anillo 1; Gerencia de Operaciones puede gestionar roles de Anillo 2 y Anillo 3.",
      },
    ],
    procedures: [
      {
        id: "proc-usuarios-invitar",
        title: "Invitar un operador con el rol mínimo necesario",
        goal: "Dar acceso acotado sin sobre-privilegiar cuentas.",
        requiresWrite: true,
        steps: [
          "Revisa en la Matriz RBAC qué rol cubre exactamente las funciones del nuevo integrante.",
          "Crea la invitación en /admin/usuarios con MFA reciente.",
          "Acompaña al operador en su primer ingreso para enrolar TOTP aal2 y abrir su Día 1 en /admin/ayuda.",
        ],
        expected:
          "El operador ingresa con MFA obligatorio y ve únicamente sus módulos autorizados.",
      },
    ],
    cautions: ["Ningún administrador puede modificar su propio rol ni suspenderse a sí mismo."],
    dontTouch: ["No asignes SUPERADMIN para tareas operativas de catálogo, soporte o logística."],
    checklist: [
      "Aplica siempre el principio de menor privilegio.",
      "Suspende de inmediato cuentas inactivas o comprometidas.",
    ],
    faqs: [
      {
        question: "¿Puede el sistema quedarse sin ningún SUPERADMIN activo?",
        answer:
          "No. Un bloqueo serializado en PostgreSQL impide degradar o suspender al último SUPERADMIN activo.",
      },
    ],
    relatedModuleIds: ["mod-seguridad", "mod-auditoria", "mod-ayuda"],
    relatedPlaybookIds: ["flujo-gobierno-mfa-y-recuperacion-dr"],
    keywords: ["usuarios", "roles", "rbac", "anillos", "invitaciones", "equipo"],
  },
  {
    id: "mod-seguridad",
    route: "/admin/seguridad",
    title: "Seguridad",
    groupId: "sistema",
    groupTitle: "Sistema y control",
    area: "sistema",
    readPermission: "security:read_own",
    writePermission: "security:write_own",
    requiresStepUpMfa: true,
    summary:
      "Estado de tu autenticador TOTP aal2, códigos de respaldo HMAC-SHA256 y actividad reciente.",
    purpose:
      "Permite a cualquier administrador mantener su propio segundo factor al día, regenerar códigos de recuperación y revisar su actividad de seguridad.",
    whenToUse: [
      "En tu Día 1 para guardar tus códigos de respaldo en un gestor seguro.",
      "Cuando necesites renovar step-up MFA o revisar tu historial de accesos.",
    ],
    concepts: [
      {
        term: "Step-up MFA (≤ 10 min)",
        definition:
          "Verificación reciente de tu código TOTP de 6 dígitos requerida para ejecutar mutaciones administrativas sensibles.",
      },
    ],
    procedures: [
      {
        id: "proc-seguridad-codigos",
        title: "Regenerar y resguardar códigos de recuperación",
        goal: "Evitar quedar bloqueado si pierdes tu dispositivo autenticador.",
        requiresWrite: true,
        steps: [
          "Abre /admin/seguridad y verifica tu estado MFA aal2.",
          "Confirma tu código TOTP actual para generar un nuevo lote de códigos de respaldo.",
          "Guárdalos en un gestor de contraseñas seguro fuera del navegador.",
        ],
        expected:
          "Los códigos anteriores quedan invalidados y los nuevos se almacenan solo como hash HMAC.",
      },
    ],
    cautions: ["Las sesiones expiran tras 30 minutos de inactividad o 12 horas absolutas."],
    dontTouch: ["Nunca compartas tu secreto TOTP ni tus códigos de respaldo con ningún compañero."],
    checklist: [
      "Conserva códigos de respaldo vigentes fuera del equipo compartido.",
      "Revisa tu pestaña Actividad de seguridad ante cualquier alerta inusual.",
    ],
    faqs: [
      {
        question: "¿Qué pasa si uso un código de recuperación?",
        answer:
          "Queda consumido de inmediato y el sistema te exigirá re-enrolar TOTP antes de operar nuevamente.",
      },
    ],
    relatedModuleIds: ["mod-auditoria", "mod-usuarios", "mod-ayuda"],
    relatedPlaybookIds: ["flujo-gobierno-mfa-y-recuperacion-dr"],
    keywords: ["seguridad", "mfa", "totp", "aal2", "recuperacion", "sesiones"],
  },
  {
    id: "mod-auditoria",
    route: "/admin/auditoria",
    title: "Auditoría",
    groupId: "sistema",
    groupTitle: "Sistema y control",
    area: "sistema",
    readPermission: "audit:read",
    writePermission: null,
    requiresStepUpMfa: false,
    summary: "Registro inmutable AdminActionLog, banderas selfDealing y eventos de seguridad.",
    purpose:
      "Brinda trazabilidad completa e inmutable de quién ejecutó cada cambio administrativo, cuándo, sobre qué registro y con qué identificador de solicitud.",
    whenToUse: [
      "Para investigar cambios inesperados en precios, usuarios, bóveda o reembolsos.",
      "Para revisar alertas selfDealing o eventos de autenticación fallida.",
    ],
    concepts: [
      {
        term: "Bandera selfDealing",
        definition:
          "Marca automática de auditoría cuando un operador interviene sobre una entidad vinculada a sí mismo o de alto impacto sensible.",
      },
    ],
    procedures: [
      {
        id: "proc-auditoria-investigar",
        title: "Rastrear una acción administrativa por filtro o requestId",
        goal: "Reconstruir una línea de tiempo exacta sin exponer secretos.",
        steps: [
          "Filtra en /admin/auditoria por acción, tipo de entidad o bandera selfDealing.",
          "Cruza el requestId cuando necesites correlacionar múltiples cambios de una misma operación.",
          "Revisa los eventos de seguridad ante intentos repetidos de acceso.",
        ],
        expected: "Evidencia completa y verificable para cumplimiento y control interno.",
      },
    ],
    cautions: ["El registro de auditoría es append-only; nadie puede editar ni borrar entradas."],
    dontTouch: ["No ignores alertas selfDealing sin validar el contexto operativo."],
    checklist: [
      "Revisa semanalmente filtros de selfDealing y cambios en usuarios o bóveda.",
      "Conserva el requestId al escalar un incidente técnico.",
    ],
    faqs: [
      {
        question: "¿La auditoría guarda secretos o contraseñas?",
        answer: "No. Los metadatos redactan automáticamente secretos, tokens y PII sensible.",
      },
    ],
    relatedModuleIds: ["mod-salud", "mod-usuarios", "mod-seguridad"],
    relatedPlaybookIds: ["flujo-gobierno-mfa-y-recuperacion-dr"],
    keywords: ["auditoria", "logs", "selfdealing", "trazabilidad", "eventos"],
  },
  {
    id: "mod-salud",
    route: "/admin/salud",
    title: "Salud y respaldos",
    groupId: "sistema",
    groupTitle: "Sistema y control",
    area: "sistema",
    readPermission: "audit:read",
    writePermission: null,
    requiresStepUpMfa: false,
    summary:
      "Salud de PG 17/RLS, frescura de respaldos GPG cifrados en R2 y simulacros mensuales DR.",
    purpose:
      "Permite verificar la continuidad del negocio comprobando latencia de base de datos, estado del outbox, backups cifrados recientes y simulacros de restauración.",
    whenToUse: [
      "Para confirmar que el respaldo cifrado tenga menos de 36 horas y el simulacro DR mensual esté vigente.",
      "Para detectar eventos dead-letter en el outbox de integraciones.",
    ],
    concepts: [
      {
        term: "Simulacro DR (Disaster Recovery)",
        definition:
          "Restauración real y periódica de un respaldo GPG cifrado en una base aislada para comprobar que el backup es recuperable.",
      },
    ],
    procedures: [
      {
        id: "proc-salud-verificar",
        title: "Auditar la postura de salud y recuperación",
        goal: "Confirmar continuidad operativa sin puntos ciegos.",
        steps: [
          "Revisa el estado general de PostgreSQL 17, latencia y conteo de dead letters en /admin/salud.",
          "Confirma la fecha del último respaldo GPG exitoso (≤ 36 h) y del último simulacro DR.",
          "Escala inmediatamente a ingeniería si un respaldo aparece vencido o fallido.",
        ],
        expected: "Respaldos y recuperación verificados de forma continua.",
      },
    ],
    cautions: ["Las capturas de salud jamás almacenan PII ni telemetría individual."],
    dontTouch: ["No postergues la revisión de respaldos fallidos o dead letters acumulados."],
    checklist: [
      "Confirma respaldo exitoso reciente (≤ 36 h).",
      "Verifica que el simulacro DR mensual esté al día.",
    ],
    faqs: [
      {
        question: "¿Quién puede consultar Salud y respaldos?",
        answer:
          "Los roles con permiso audit:read (SUPERADMIN, Gerencia de Operaciones y Analista Financiero).",
      },
    ],
    relatedModuleIds: ["mod-auditoria", "mod-integraciones", "mod-hoy"],
    relatedPlaybookIds: ["flujo-gobierno-mfa-y-recuperacion-dr"],
    keywords: ["salud", "backups", "respaldos", "gpg", "dr", "recuperacion", "monitoreo"],
  },
  {
    id: "mod-ayuda",
    route: "/admin/ayuda",
    title: "Ayuda y novedades",
    groupId: "sistema",
    groupTitle: "Sistema y control",
    area: "sistema",
    readPermission: "dashboard:read",
    writePermission: "dashboard:read",
    requiresStepUpMfa: true,
    summary:
      "Programa de capacitación por rol, Día 1, flujos E2E, guías interactivas, referencia y novedades.",
    purpose:
      "Acompaña a cada uno de los ocho roles desde su primer día con rutinas, flujos interactivos guardados en PostgreSQL, reglas rápidas, glosario y novedades.",
    whenToUse: [
      "En tu Día 1 para completar tu recorrido inicial y dominar tus módulos autorizados.",
      "En cualquier pantalla pulsando ? para abrir ayuda contextual y saltar a la guía completa.",
    ],
    concepts: [
      {
        term: "Progreso persistido por rol",
        definition:
          "Tu avance paso a paso en Día 1, flujos E2E y guías de módulo se guarda en PostgreSQL por usuario.",
      },
      {
        term: "Simulador de rol (SUPERADMIN)",
        definition:
          "Permite al SUPERADMIN previsualizar exactamente qué capacitación y módulos ve cualquiera de los otros siete roles sin alterar su propio progreso.",
      },
    ],
    procedures: [
      {
        id: "proc-ayuda-capacitacion",
        title: "Completar tu capacitación inicial y valorar guías",
        goal: "Dominar tus módulos autorizados y reportar mejoras de documentación.",
        requiresWrite: true,
        steps: [
          "Abre la pestaña Día 1 y Rutina en /admin/ayuda y completa tu recorrido interactivo.",
          "Explora Flujos E2E y Módulos filtrados automáticamente para tu rol.",
          "Valora cada guía al final para ayudar a mantener la documentación siempre clara.",
        ],
        expected:
          "Tu porcentaje de avance queda guardado en PostgreSQL y despejas tus novedades pendientes.",
      },
    ],
    cautions: ["El selector de simulación de rol solo se habilita para SUPERADMIN."],
    dontTouch: [
      "Nunca incluyas datos personales de clientes en comentarios de valoración de guías.",
    ],
    checklist: [
      "Completa tu recorrido de Día 1 en tu primera semana.",
      "Marca como leídas las novedades dirigidas a tu rol tras revisarlas.",
    ],
    faqs: [
      {
        question: "¿Cómo abro la ayuda contextual desde cualquier pantalla?",
        answer:
          "Pulsa la tecla ? (fuera de un campo de texto) o haz clic en el botón ? de la barra superior.",
      },
    ],
    relatedModuleIds: ["mod-dashboard", "mod-hoy", "mod-seguridad"],
    relatedPlaybookIds: ["flujo-apertura-y-cierre-turno"],
    keywords: [
      "ayuda",
      "capacitacion",
      "dia 1",
      "flujos",
      "playbooks",
      "novedades",
      "rbac",
      "glosario",
    ],
  },
];

export const adminModuleGuides: readonly AdminModuleGuide[] = seeds.map((seed) => ({
  ...seed,
  version: 1,
}));
