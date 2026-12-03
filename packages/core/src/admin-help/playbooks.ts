import { adminRoles } from "../rbac.js";
import type { AdminRolePlaybook } from "./types.js";

export const adminRolePlaybooks: readonly AdminRolePlaybook[] = [
  {
    id: "flujo-apertura-y-cierre-turno",
    title: "Rutina diaria: Dashboard, Bandeja de hoy y Notificaciones",
    area: "operacion",
    summary:
      "Arranca y cierra tu turno priorizando insights del negocio, colas accionables y alertas críticas filtradas para tu rol.",
    trigger: "Al iniciar cada jornada operativa y 20 minutos antes de cerrar turno.",
    durationHint: "5–10 min",
    roles: adminRoles,
    steps: [
      {
        id: "paso-dashboard",
        title: "Revisar pulso ejecutivo e insights del periodo",
        route: "/admin",
        moduleLabel: "Dashboard",
        ownerRoles: adminRoles,
        action:
          "Alterna entre 7 y 30 días en /admin, identifica alertas críticas o caídas de conversión y anota prioridades de tu área.",
        verification: "Cada insight crítico tiene un responsable claro o enlace abierto.",
      },
      {
        id: "paso-hoy",
        title: "Despejar colas operativas del día",
        route: "/admin/hoy",
        moduleLabel: "Bandeja de hoy",
        ownerRoles: adminRoles,
        action:
          "Atiende pedidos pagados sin alistar, envíos vencidos, transferencias manuales o eventos fallidos visibles para tu rol.",
        verification: "Los contadores urgentes de tu área bajan a cero o quedan escalados.",
      },
      {
        id: "paso-notificaciones",
        title: "Verificar y cerrar notificaciones atendidas",
        route: "/admin/notificaciones",
        moduleLabel: "Notificaciones",
        ownerRoles: adminRoles,
        action:
          "Filtra alertas Críticas y Sin leer, valida cada caso vinculado y márcalas como leídas solo después de confirmar resolución.",
        verification:
          "El badge de la barra lateral refleja únicamente alertas realmente pendientes.",
        gateBadge: "Step-up MFA ≤ 10 min",
      },
    ],
    edgeCases: [
      {
        scenario: "Aparece un evento fallido del outbox y tu rol no tiene acceso a integraciones.",
        resolution:
          "No ignores la alerta; escálala de inmediato a Gerencia de Operaciones o SUPERADMIN con el identificador del registro.",
      },
    ],
    dontTouch: [
      "No marques notificaciones críticas como leídas sin verificar el registro destino.",
    ],
    relatedModuleIds: ["mod-dashboard", "mod-hoy", "mod-notificaciones"],
    keywords: ["dashboard", "hoy", "bandeja", "notificaciones", "turno", "rutina", "insights"],
    version: 1,
  },
  {
    id: "flujo-catalogo-y-stock-wac",
    title: "Alta de producto, taxonomía, medios R2 y control WAC",
    area: "comercial",
    summary:
      "Lleva un producto desde su clasificación en categoría y marca hasta quedar publicado En tienda con stock y costo promedio exactos.",
    trigger: "Al ingresar una nueva referencia al portafolio o recibir inventario de proveedor.",
    durationHint: "10–15 min",
    roles: ["SUPERADMIN", "OPERATIONS_MANAGER", "STORE_MANAGER", "INVENTORY_BUYER", "CMS_EDITOR"],
    steps: [
      {
        id: "paso-taxonomia",
        title: "Verificar o crear categoría y marca",
        route: "/admin/categorias",
        moduleLabel: "Categorías y marcas",
        ownerRoles: ["SUPERADMIN", "OPERATIONS_MANAGER", "STORE_MANAGER", "INVENTORY_BUYER"],
        action:
          "Confirma que la categoría y marca existan con slugs limpios en minúsculas antes de crear el producto.",
        verification: "La taxonomía aparece activa en el selector de creación de producto.",
        gateBadge: "catalog:write + MFA",
      },
      {
        id: "paso-producto",
        title: "Crear producto, variante inicial y subir medios R2",
        route: "/admin/catalogo",
        moduleLabel: "Productos",
        ownerRoles: ["SUPERADMIN", "OPERATIONS_MANAGER", "STORE_MANAGER", "INVENTORY_BUYER"],
        action:
          "Registra nombre, SKU, precio entero en COP, GTIN/EAN, dimensiones, regla Serial/IMEI e imágenes validadas en R2.",
        verification: "La ficha carga sin errores y las imágenes muestran texto alternativo claro.",
        gateBadge: "BigInt COP + R2",
      },
      {
        id: "paso-inventario",
        title: "Cargar existencias, validar colchón y confirmar visibilidad",
        route: "/admin/inventario",
        moduleLabel: "Inventario",
        ownerRoles: ["SUPERADMIN", "OPERATIONS_MANAGER", "STORE_MANAGER", "INVENTORY_BUYER"],
        action:
          "Recepciona compra (o ajusta stock si no es serializado) y confirma colchón de seguridad y disponible proyectado.",
        verification:
          "El chip de visibilidad del producto muestra En tienda y el costo WAC quedó actualizado.",
        gateBadge: "Kardex WAC",
      },
    ],
    edgeCases: [
      {
        scenario:
          "La variante requiere seguimiento por Serial/IMEI y el ajuste manual aparece bloqueado.",
        resolution:
          "Es el comportamiento esperado: registra el ingreso mediante orden de compra o carga serializada.",
      },
    ],
    dontTouch: ["No publiques productos con precio en 0, sin imágenes o con GTIN inventado."],
    relatedModuleIds: ["mod-categorias", "mod-catalogo", "mod-inventario"],
    keywords: [
      "catalogo",
      "producto",
      "variante",
      "inventario",
      "stock",
      "wac",
      "gtin",
      "categorias",
      "marcas",
    ],
    version: 1,
  },
  {
    id: "flujo-promociones-y-venta-asistida",
    title: "Campañas comerciales: cupones, escalas mayoristas, paquetes y venta asistida",
    area: "comercial",
    summary:
      "Configura incentivos comerciales en pesos COP enteros sin conflictos de precedencia y cierra ventas acompañadas con enlaces únicos.",
    trigger: "Al lanzar una campaña promocional, tarifa por volumen o cotizar un carrito asistido.",
    durationHint: "8–12 min",
    roles: [
      "SUPERADMIN",
      "OPERATIONS_MANAGER",
      "STORE_MANAGER",
      "INVENTORY_BUYER",
      "FINANCE_ANALYST",
      "CUSTOMER_SUPPORT",
    ],
    steps: [
      {
        id: "paso-mayorista",
        title: "Definir escalas de volumen respetando precedencia",
        route: "/admin/mayorista",
        moduleLabel: "Escalas mayoristas",
        ownerRoles: ["SUPERADMIN", "OPERATIONS_MANAGER", "STORE_MANAGER"],
        action:
          "Configura tarifas por cantidad verificando la precedencia variante > producto > categoría > global y el margen sobre WAC.",
        verification: "La escala aparece activa y recalcula carritos elegibles en vivo.",
        gateBadge: "BigInt COP + MFA",
      },
      {
        id: "paso-cupones",
        title: "Activar cupones con vigencia Bogotá y topes claros",
        route: "/admin/cupones",
        moduleLabel: "Cupones",
        ownerRoles: ["SUPERADMIN", "OPERATIONS_MANAGER", "STORE_MANAGER"],
        action:
          "Crea cupones porcentuales o de monto fijo definiendo fechas en America/Bogota, subtotal mínimo y límites por cliente.",
        verification: "El código valida correctamente en /carrito y respeta exclusiones.",
      },
      {
        id: "paso-paquetes",
        title: "Publicar combos y paquetes promocionales",
        route: "/admin/paquetes",
        moduleLabel: "Paquetes y bundles",
        ownerRoles: ["SUPERADMIN", "OPERATIONS_MANAGER", "STORE_MANAGER"],
        action:
          "Arma paquetes SKU | cantidad asegurando disponibilidad de todos los componentes y precio base ≥ descuento.",
        verification: "El botón Añadir paquete aparece en la PDP de sus productos.",
      },
      {
        id: "paso-venta-asistida",
        title: "Emitir enlace de pago único para cierre acompañado",
        route: "/admin/venta-asistida",
        moduleLabel: "Venta asistida",
        ownerRoles: ["SUPERADMIN", "OPERATIONS_MANAGER", "STORE_MANAGER", "CUSTOMER_SUPPORT"],
        action:
          "Arma el carrito del cliente y comparte el enlace /pagar/[token] por canal privado.",
        verification: "El enlace expira automáticamente tras usarse una sola vez.",
        gateBadge: "Token SHA-256",
      },
    ],
    edgeCases: [
      {
        scenario:
          "Necesitas cambiar los productos dentro de un paquete que ya está en carritos activos.",
        resolution:
          "Archiva el paquete anterior y crea uno nuevo para proteger la composición de los carritos en curso.",
      },
    ],
    dontTouch: [
      "Nunca pegues enlaces /pagar/[token] en comentarios públicos ni bitácoras compartidas.",
    ],
    relatedModuleIds: ["mod-cupones", "mod-mayorista", "mod-paquetes", "mod-venta-asistida"],
    keywords: ["cupones", "mayorista", "paquetes", "bundles", "venta asistida", "promociones"],
    version: 1,
  },
  {
    id: "flujo-pedido-pago-y-despacho-serial",
    title: "De pedido pagado a despacho multi-bulto con Serial/IMEI",
    area: "pedidos",
    summary:
      "Coordina la validación financiera del pedido, la asignación exacta de seriales en bodega y la emisión idempotente de guías.",
    trigger:
      "Al confirmarse un pago Wompi, aprobarse una transferencia o habilitarse un pedido COD.",
    durationHint: "10 min",
    roles: [
      "SUPERADMIN",
      "OPERATIONS_MANAGER",
      "STORE_MANAGER",
      "FULFILLMENT",
      "CUSTOMER_SUPPORT",
      "FINANCE_ANALYST",
    ],
    steps: [
      {
        id: "paso-validar-pago",
        title: "Confirmar estado financiero PAID o COD habilitado",
        route: "/admin/pagos",
        moduleLabel: "Pagos y COD",
        ownerRoles: ["SUPERADMIN", "OPERATIONS_MANAGER", "FINANCE_ANALYST"],
        action:
          "Para transferencias manuales verifica el abono real en banco e ingresa la referencia externa; para Wompi confirma captura exitosa.",
        verification: "El pedido figura como PAID en /admin/pedidos.",
        gateBadge: "payments:write + MFA",
      },
      {
        id: "paso-ficha-pedido",
        title: "Auditar la ficha 360 del pedido antes de alistar",
        route: "/admin/pedidos",
        moduleLabel: "Pedidos",
        ownerRoles: [
          "SUPERADMIN",
          "OPERATIONS_MANAGER",
          "STORE_MANAGER",
          "FULFILLMENT",
          "CUSTOMER_SUPPORT",
        ],
        action:
          "Abre /admin/pedidos/[id], revisa dirección DANE, modalidad (nacional, local Bogotá o recogida) y SKUs con serial.",
        verification: "No existen bloqueos de pago ni cancelaciones pendientes.",
      },
      {
        id: "paso-despacho",
        title: "Alistar, asignar Serial/IMEI y emitir guía",
        route: "/admin/logistica",
        moduleLabel: "Logística y envíos",
        ownerRoles: ["SUPERADMIN", "OPERATIONS_MANAGER", "STORE_MANAGER", "FULFILLMENT"],
        action:
          "Empaca los bultos declarando peso y dimensiones, vincula cada Serial/IMEI a la bodega exacta y emite la guía.",
        verification:
          "El envío pasa a SHIPPED, el serial queda sellado en kardex y el cliente recibe tracking.",
        gateBadge: "Idempotencia + Serial",
      },
    ],
    edgeCases: [
      {
        scenario: "La transportadora responde con timeout y la guía queda en estado UNCERTAIN.",
        resolution:
          "Ejecuta la acción de conciliación antes de reintentar para no generar una doble guía cobrada.",
      },
    ],
    dontTouch: [
      "Nunca despaches un pedido con pago PENDING sin confirmación bancaria ni sin cobertura COD activa.",
    ],
    relatedModuleIds: ["mod-pagos", "mod-pedidos", "mod-logistica"],
    keywords: ["pedidos", "despacho", "serial", "imei", "envios", "guias", "logistica", "cod"],
    version: 1,
  },
  {
    id: "flujo-retracto-garantia-y-pqr",
    title: "Servicio al cliente: Retracto Ley 1480, Garantías por serial, PQR y Reseñas",
    area: "pedidos",
    summary:
      "Atiende todo el ciclo posventa colombiano con cálculo exacto de días hábiles, verificación física de seriales y moderación de reseñas.",
    trigger:
      "Cuando un comprador abre una PQR, solicita retracto/cambio, reclama garantía o deja una reseña.",
    durationHint: "8–15 min",
    roles: [
      "SUPERADMIN",
      "OPERATIONS_MANAGER",
      "STORE_MANAGER",
      "CUSTOMER_SUPPORT",
      "FULFILLMENT",
      "CMS_EDITOR",
    ],
    steps: [
      {
        id: "paso-retractos",
        title: "Validar retracto o cambio dentro de 5 días hábiles CO",
        route: "/admin/retractos",
        moduleLabel: "Retractos y cambios",
        ownerRoles: ["SUPERADMIN", "OPERATIONS_MANAGER", "STORE_MANAGER", "CUSTOMER_SUPPORT"],
        action:
          "Verifica la entrega, aprueba con nota detallada (≥ 10 caracteres) y confirma recepción física para sincronizar el reembolso.",
        verification: "El reembolso asociado queda sincronizado en la misma transacción.",
        gateBadge: "Ley 1480 + MFA",
      },
      {
        id: "paso-garantias",
        title: "Confirmar Serial/IMEI y dictaminar garantía",
        route: "/admin/garantias",
        moduleLabel: "Garantías por serial",
        ownerRoles: ["SUPERADMIN", "OPERATIONS_MANAGER", "STORE_MANAGER", "CUSTOMER_SUPPORT"],
        action:
          "Coteja el Serial/IMEI devuelto contra el envío original y registra el diagnóstico técnico antes de aprobar reposición o devolución.",
        verification: "El serial queda trazado y la resolución auditada.",
      },
      {
        id: "paso-soporte",
        title: "Responder PQR dentro del SLA legal (10/15 días hábiles)",
        route: "/admin/soporte",
        moduleLabel: "Soporte y PQR",
        ownerRoles: ["SUPERADMIN", "OPERATIONS_MANAGER", "STORE_MANAGER", "CUSTOMER_SUPPORT"],
        action:
          "Prioriza tickets por vencimiento SLA, responde con claridad y cierra únicamente tras resolver.",
        verification: "El ticket cambia a Resuelto/Cerrado dentro del plazo legal.",
      },
      {
        id: "paso-resenas",
        title: "Moderar reseñas de compras entregadas",
        route: "/admin/resenas",
        moduleLabel: "Reseñas",
        ownerRoles: [
          "SUPERADMIN",
          "OPERATIONS_MANAGER",
          "STORE_MANAGER",
          "CUSTOMER_SUPPORT",
          "CMS_EDITOR",
        ],
        action:
          "Aprueba o rechaza opiniones pendientes y marca como Destacada aquellas que aporten valor en portada.",
        verification: "La PDP y JSON-LD actualizan el promedio verificado al instante.",
      },
    ],
    edgeCases: [
      {
        scenario: "Un cliente pide cancelar un retracto ya aprobado.",
        resolution:
          "Aplica la transición CANCEL desde /admin/retractos para que el reembolso vinculado se cancele atómicamente.",
      },
    ],
    dontTouch: [
      "Nunca apruebes una garantía serializada sin confirmar la recepción física de la unidad.",
    ],
    relatedModuleIds: ["mod-retractos", "mod-garantias", "mod-soporte", "mod-resenas"],
    keywords: ["retracto", "ley 1480", "garantias", "pqr", "soporte", "resenas", "posventa"],
    version: 1,
  },
  {
    id: "flujo-crm-fidelizacion-y-recuperacion",
    title: "CRM 360, fidelización, segmentos, lifecycle y carritos abandonados",
    area: "clientes",
    summary:
      "Conecta el conocimiento del cliente con campañas consentidas Ley 1581, puntos de lealtad y recuperación de checkout.",
    trigger: "Al gestionar seguimiento de clientes, lanzar campañas de retención o atender bajas.",
    durationHint: "10–15 min",
    roles: [
      "SUPERADMIN",
      "OPERATIONS_MANAGER",
      "STORE_MANAGER",
      "CUSTOMER_SUPPORT",
      "FINANCE_ANALYST",
    ],
    steps: [
      {
        id: "paso-crm",
        title: "Consultar ficha 360 y consentimientos del cliente",
        route: "/admin/crm",
        moduleLabel: "Clientes (CRM 360)",
        ownerRoles: ["SUPERADMIN", "OPERATIONS_MANAGER", "STORE_MANAGER", "CUSTOMER_SUPPORT"],
        action:
          "Verifica identidades, tareas abiertas y consentimientos vigentes; escala duplicados o supresión Ley 1581 al Anillo 1.",
        verification: "El contacto tiene historial limpio y tareas asignadas.",
        gateBadge: "Ley 1581",
      },
      {
        id: "paso-segmentos-lifecycle",
        title: "Activar segmentos auditables y recorridos de ciclo de vida",
        route: "/admin/segmentos",
        moduleLabel: "Segmentos",
        ownerRoles: ["SUPERADMIN", "OPERATIONS_MANAGER", "STORE_MANAGER", "CUSTOMER_SUPPORT"],
        action:
          "Prueba criterios RFM en borrador, congela el segmento al activarlo y vincula un recorrido en /admin/lifecycle.",
        verification: "Los envíos se encolan respetando consentimiento y supresión RFC 8058.",
      },
      {
        id: "paso-carritos-y-lealtad",
        title: "Supervisar carritos abandonados, suscriptores y puntos",
        route: "/admin/carritos-abandonados",
        moduleLabel: "Carritos abandonados",
        ownerRoles: ["SUPERADMIN", "OPERATIONS_MANAGER", "STORE_MANAGER", "CUSTOMER_SUPPORT"],
        action:
          "Revisa tasas de recuperación en /admin/carritos-abandonados, bajas en /admin/newsletter y libro de puntos en /admin/fidelizacion.",
        verification: "Cero envíos a contactos suprimidos y puntos cuadrados contra compras.",
      },
    ],
    edgeCases: [
      {
        scenario:
          "Un cliente ejerce Hábeas Data solicitando supresión pero tiene un retracto abierto.",
        resolution:
          "El sistema bloquea la supresión hasta cerrar las obligaciones posventa/fiscales activas.",
      },
    ],
    dontTouch: ["Nunca reactives envíos promocionales a un contacto que solicitó baja RFC 8058."],
    relatedModuleIds: [
      "mod-crm",
      "mod-segmentos",
      "mod-lifecycle",
      "mod-carritos-abandonados",
      "mod-fidelizacion",
      "mod-newsletter",
    ],
    keywords: [
      "crm",
      "segmentos",
      "lifecycle",
      "carritos",
      "fidelizacion",
      "newsletter",
      "ley 1581",
    ],
    version: 1,
  },
  {
    id: "flujo-venta-corporativa-b2b",
    title: "Venta corporativa B2B: oportunidad, lista de precios y propuesta sellada",
    area: "clientes",
    summary:
      "Atiende solicitudes de empresas desde la captura en /empresas hasta la emisión de una propuesta con precios congelados.",
    trigger: "Al recibirse una nueva oportunidad empresarial en /admin/b2b.",
    durationHint: "10–15 min",
    roles: [
      "SUPERADMIN",
      "OPERATIONS_MANAGER",
      "STORE_MANAGER",
      "CUSTOMER_SUPPORT",
      "FINANCE_ANALYST",
    ],
    steps: [
      {
        id: "paso-b2b-calificar",
        title: "Calificar la oportunidad y revisar la organización en CRM",
        route: "/admin/b2b",
        moduleLabel: "Canal B2B",
        ownerRoles: ["SUPERADMIN", "OPERATIONS_MANAGER", "STORE_MANAGER"],
        action:
          "Revisa NIT, requerimiento y contacto en /admin/b2b/[id] y confirma que la organización esté verificada en CRM.",
        verification: "Oportunidad calificada con requisitos claros de cantidades y entrega.",
      },
      {
        id: "paso-b2b-propuesta",
        title: "Emitir versión de propuesta sellada y usar Copiloto 0-PII",
        route: "/admin/b2b",
        moduleLabel: "Canal B2B",
        ownerRoles: ["SUPERADMIN", "OPERATIONS_MANAGER", "STORE_MANAGER"],
        action:
          "Asigna lista de precios B2B, valida techo contra catálogo, emite versión con MFA y consulta prioridades en el Copiloto 0-PII.",
        verification:
          "Enlace /propuesta/[token] emitido con precios congelados hasta su fecha de vencimiento.",
        gateBadge: "b2b:write + 0-PII",
      },
    ],
    edgeCases: [
      {
        scenario: "La empresa pide cambiar cantidades después de emitida la propuesta.",
        resolution:
          "Genera una nueva versión de propuesta; la versión anterior queda registrada para trazabilidad.",
      },
    ],
    dontTouch: ["No compartas precios de lista B2B en páginas públicas ni mezcles cupones retail."],
    relatedModuleIds: ["mod-b2b", "mod-crm", "mod-mayorista", "mod-pedidos"],
    keywords: ["b2b", "empresas", "propuesta", "copiloto", "corporativo"],
    version: 1,
  },
  {
    id: "flujo-finanzas-uvt-y-facturacion-dian",
    title: "Cierre financiero: ingresos netos, vigilancia 3.500 UVT, DIAN y RFM",
    area: "finanzas",
    summary:
      "Concilia caja real, vigila el tope fiscal de 3.500 UVT, controla documentos DIAN y revisa el valor neto de clientes.",
    trigger: "Al cierre diario de caja, conciliación semanal COD y control mensual de UVT.",
    durationHint: "10–15 min",
    roles: ["SUPERADMIN", "OPERATIONS_MANAGER", "FINANCE_ANALYST"],
    steps: [
      {
        id: "paso-conciliar-pagos",
        title: "Conciliar transferencias, Wompi y remesas COD",
        route: "/admin/pagos",
        moduleLabel: "Pagos y COD",
        ownerRoles: ["SUPERADMIN", "OPERATIONS_MANAGER", "FINANCE_ANALYST"],
        action:
          "Confirma transferencias pendientes, resuelve discrepancias COD y revisa webhooks tardíos de Wompi.",
        verification: "Cero discrepancias abiertas sin responsable.",
        gateBadge: "payments:write + MFA",
      },
      {
        id: "paso-finanzas-uvt",
        title: "Auditar ingresos netos, margen WAC y umbral 3.500 UVT",
        route: "/admin/finanzas",
        moduleLabel: "Resumen y UVT",
        ownerRoles: ["SUPERADMIN", "OPERATIONS_MANAGER", "FINANCE_ANALYST"],
        action:
          "Revisa ingresos netos descontando anulaciones/reembolsos, evalúa la barra de 3.500 UVT y exporta CSV si necesitas soporte.",
        verification: "Margen y consumo UVT verificados en pesos COP enteros.",
        gateBadge: "3.500 UVT + CSV",
      },
      {
        id: "paso-dian-rfm",
        title: "Verificar facturación DIAN y cohortes RFM/LTV",
        route: "/admin/facturacion",
        moduleLabel: "Facturación DIAN",
        ownerRoles: ["SUPERADMIN", "OPERATIONS_MANAGER", "FINANCE_ANALYST"],
        action:
          "Concilia documentos en estado UNCERTAIN, verifica notas crédito emitidas y analiza LTV neto en /admin/analitica-rfm.",
        verification: "Documentos fiscales al día sin duplicados de numeración.",
        gateBadge: "DIAN UBL 2.1",
      },
    ],
    edgeCases: [
      {
        scenario: "La barra de 3.500 UVT supera el 80 % preventivo.",
        resolution:
          "Escala de inmediato a dirección y contabilidad para planificar transición de régimen tributario sin interrupción.",
      },
    ],
    dontTouch: ["Nunca reemitas una factura en estado UNCERTAIN sin ejecutar conciliación previa."],
    relatedModuleIds: [
      "mod-pagos",
      "mod-finanzas",
      "mod-facturacion",
      "mod-analitica-rfm",
      "mod-canales",
    ],
    keywords: ["finanzas", "uvt", "dian", "rfm", "ltv", "pagos", "conciliacion"],
    version: 1,
  },
  {
    id: "flujo-cms-live-edit-y-privacidad",
    title: "Publicación CMS, edición en vivo en tienda y cumplimiento Ley 1581",
    area: "sistema",
    summary:
      "Publica contenido editorial con tokens vivos, activos optimizados en R2, redirecciones SEO limpias y control de versión de privacidad.",
    trigger: "Al publicar una campaña editorial, actualizar políticas o reorganizar URLs.",
    durationHint: "8–12 min",
    roles: ["SUPERADMIN", "OPERATIONS_MANAGER", "STORE_MANAGER", "CMS_EDITOR"],
    steps: [
      {
        id: "paso-medios-r2",
        title: "Preparar activos accesibles en Mediateca R2",
        route: "/admin/medios",
        moduleLabel: "Mediateca",
        ownerRoles: ["SUPERADMIN", "OPERATIONS_MANAGER", "STORE_MANAGER", "CMS_EDITOR"],
        action:
          "Sube imágenes validadas con texto alternativo descriptivo y copia su identificador.",
        verification: "Activo optimizado sin EXIF listo para referenciar.",
        gateBadge: "WCAG Alt + R2",
      },
      {
        id: "paso-cms-bloques",
        title: "Editar bloques con tokens y validar con Modo edición en tienda",
        route: "/admin/paginas",
        moduleLabel: "Páginas CMS",
        ownerRoles: ["SUPERADMIN", "OPERATIONS_MANAGER", "STORE_MANAGER", "CMS_EDITOR"],
        action:
          "Crea una versión inmutable con tokens {{whatsapp}}/{{correo}}, activa Modo edición en tienda para revisar y publica con MFA.",
        verification: "La página pública renderiza sin marcadores {{...}} sin resolver.",
        gateBadge: "Live Edit aal2",
      },
      {
        id: "paso-redirecciones-y-privacidad",
        title: "Configurar redirecciones SEO y versión de privacidad si aplica",
        route: "/admin/redirecciones",
        moduleLabel: "Redirecciones SEO",
        ownerRoles: ["SUPERADMIN", "OPERATIONS_MANAGER", "STORE_MANAGER", "CMS_EDITOR"],
        action:
          "Si cambiaste un slug registra redirección 301/308; si modificaste textos legales coordina incrementar privacyPolicyVersion en /admin/configuracion.",
        verification: "URL antigua redirige en 1 salto y consentimiento Ley 1581 actualizado.",
        gateBadge: "Ley 1581 + SEO",
      },
    ],
    edgeCases: [
      {
        scenario:
          "Como CMS_EDITOR modificaste textos de privacidad pero no tienes acceso a /admin/configuracion.",
        resolution:
          "Notifica a Gerencia de Tienda o Anillo 1 para incrementar privacyPolicyVersion antes de anunciar el cambio.",
      },
    ],
    dontTouch: [
      "Nunca crees redirecciones desde rutas reservadas (/admin, /checkout, /mi-cuenta, /legal).",
    ],
    relatedModuleIds: ["mod-medios", "mod-paginas", "mod-redirecciones", "mod-configuracion"],
    keywords: ["cms", "paginas", "medios", "redirecciones", "live edit", "privacidad", "tokens"],
    version: 1,
  },
  {
    id: "flujo-gobierno-mfa-y-recuperacion-dr",
    title: "Gobierno de seguridad: MFA TOTP, usuarios RBAC, bóveda, auditoría y DR",
    area: "sistema",
    summary:
      "Asegura el acceso administrativo, rota secretos con cero exposición, audita alertas selfDealing y confirma respaldos recuperables.",
    trigger:
      "En ingresos de personal, rotación periódica de credenciales y revisión semanal de seguridad.",
    durationHint: "10–15 min",
    roles: ["SUPERADMIN", "OPERATIONS_MANAGER", "FINANCE_ANALYST"],
    steps: [
      {
        id: "paso-mfa-propio",
        title: "Mantener TOTP aal2 y códigos de respaldo vigentes",
        route: "/admin/seguridad",
        moduleLabel: "Seguridad",
        ownerRoles: ["SUPERADMIN", "OPERATIONS_MANAGER", "FINANCE_ANALYST"],
        action:
          "Verifica tu autenticador activo y guarda tus códigos de recuperación en un gestor seguro.",
        verification: "Sesión aal2 vigente con códigos de respaldo custodiados.",
        gateBadge: "MFA aal2",
      },
      {
        id: "paso-usuarios-y-boveda",
        title: "Administrar equipo por anillos y rotar credenciales",
        route: "/admin/usuarios",
        moduleLabel: "Usuarios",
        ownerRoles: ["SUPERADMIN", "OPERATIONS_MANAGER"],
        action:
          "Asigna solo el rol necesario en /admin/usuarios, suspende cuentas inactivas y rota secretos por ambiente en /admin/integraciones.",
        verification: "Cero cuentas sobre-privilegiadas y secretos aislados por ambiente.",
        gateBadge: "Anillo 1",
      },
      {
        id: "paso-auditoria-y-salud",
        title: "Revisar auditoría selfDealing, respaldos GPG y simulacro DR",
        route: "/admin/auditoria",
        moduleLabel: "Auditoría",
        ownerRoles: ["SUPERADMIN", "OPERATIONS_MANAGER", "FINANCE_ANALYST"],
        action:
          "Inspecciona alertas selfDealing en /admin/auditoria y valida frescura de backup (≤ 36 h) y DR mensual en /admin/salud.",
        verification: "Postura de seguridad y continuidad 100 % verificada.",
        gateBadge: "PG 17 + GPG R2",
      },
    ],
    edgeCases: [
      {
        scenario: "Un operador perdió su teléfono autenticador.",
        resolution:
          "El operador usa un código de recuperación y re-enrola TOTP; si no tiene códigos, Anillo 1 suspende la cuenta mientras se coordina el restablecimiento.",
      },
    ],
    dontTouch: [
      "Nunca compartas credenciales de administrador ni dejes un único SUPERADMIN sin respaldo.",
    ],
    relatedModuleIds: [
      "mod-seguridad",
      "mod-usuarios",
      "mod-integraciones",
      "mod-auditoria",
      "mod-salud",
    ],
    keywords: ["seguridad", "mfa", "usuarios", "boveda", "auditoria", "salud", "backup", "dr"],
    version: 1,
  },
];
