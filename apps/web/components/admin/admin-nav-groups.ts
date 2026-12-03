export interface AdminNavItem {
  readonly href: string;
  readonly label: string;
}

export interface AdminNavGroup {
  readonly id: string;
  readonly title: string;
  readonly items: readonly AdminNavItem[];
}

export interface AdminNavMetadata {
  readonly groupId: string;
  readonly groupTitle: string;
  readonly pinned?: boolean;
  readonly description: string;
  readonly keywords: readonly string[];
}

export interface SplitAdminNavigation {
  readonly pinned: readonly AdminNavItem[];
  readonly groups: readonly AdminNavGroup[];
}

const groupOrder = [
  { id: "ventas", title: "Ventas" },
  { id: "servicio", title: "Servicio al cliente" },
  { id: "catalogo", title: "Catálogo" },
  { id: "promociones", title: "Promociones" },
  { id: "marketing", title: "Marketing" },
  { id: "logistica", title: "Logística y canales" },
  { id: "finanzas", title: "Finanzas y fiscal" },
  { id: "contenido", title: "Contenido" },
  { id: "sistema", title: "Sistema y control" },
] as const;

const itemMetadataByHref: Readonly<Record<string, AdminNavMetadata>> = {
  "/admin": {
    groupId: "principal",
    groupTitle: "Principal",
    pinned: true,
    description: "Tablero ejecutivo, insights comerciales y conversión diaria.",
    keywords: [
      "dashboard",
      "inicio",
      "resumen",
      "panel",
      "insights",
      "metricas",
      "conversion",
      "home",
    ],
  },
  "/admin/hoy": {
    groupId: "principal",
    groupTitle: "Principal",
    pinned: true,
    description: "Colas operativas accionables del día: pedidos por alistar, envíos y cobros.",
    keywords: ["hoy", "bandeja", "cola", "pendientes", "alistar", "operacion"],
  },
  "/admin/notificaciones": {
    groupId: "principal",
    groupTitle: "Principal",
    pinned: true,
    description: "Buzón de alertas operativas por severidad y estado de lectura.",
    keywords: ["notificaciones", "alertas", "avisos", "criticas", "sin leer"],
  },
  "/admin/pedidos": {
    groupId: "ventas",
    groupTitle: "Ventas",
    description: "Órdenes retail y B2B, recibos, reservas y reembolsos.",
    keywords: ["ordenes", "compras", "recibos", "reembolsos", "ventas"],
  },
  "/admin/venta-asistida": {
    groupId: "ventas",
    groupTitle: "Ventas",
    description: "Carritos asistidos y enlaces de pago de un solo uso.",
    keywords: ["enlaces", "pagar", "vendedor", "cotizacion", "venta asistida"],
  },
  "/admin/b2b": {
    groupId: "ventas",
    groupTitle: "Ventas",
    description: "Listas de precios corporativas, oportunidades y propuestas B2B.",
    keywords: ["empresas", "propuestas", "corporativo", "mayoristas", "copiloto", "b2b"],
  },
  "/admin/crm": {
    groupId: "ventas",
    groupTitle: "Ventas",
    description: "Organizaciones, contactos 360, duplicados, tareas y retención.",
    keywords: ["contactos", "clientes", "crm", "organizaciones", "duplicados", "habeas data"],
  },
  "/admin/resenas": {
    groupId: "ventas",
    groupTitle: "Ventas",
    description: "Moderación MFA de reseñas de compras entregadas.",
    keywords: ["calificaciones", "opiniones", "moderacion", "resenas"],
  },
  "/admin/posventa": {
    groupId: "servicio",
    groupTitle: "Servicio al cliente",
    description: "Retractos, cambios, garantías serializadas y tickets PQR.",
    keywords: [
      "servicio al cliente",
      "rma",
      "retracto",
      "garantias",
      "devoluciones",
      "pqr",
      "soporte",
      "posventa",
    ],
  },
  "/admin/posventa?tipo=TICKETS": {
    groupId: "servicio",
    groupTitle: "Servicio al cliente",
    description: "Tickets PQR, mensajes de soporte y seguimiento de SLA.",
    keywords: ["soporte", "pqr", "tickets", "servicio al cliente", "sla", "ayuda"],
  },
  "/admin/posventa?tipo=RETURNS": {
    groupId: "servicio",
    groupTitle: "Servicio al cliente",
    description: "Solicitudes de retracto Ley 1480, devoluciones y cambios.",
    keywords: ["retracto", "retractos", "devoluciones", "cambios", "rma", "ley 1480"],
  },
  "/admin/posventa?tipo=WARRANTIES": {
    groupId: "servicio",
    groupTitle: "Servicio al cliente",
    description: "Reclamos de garantía técnica por serial o IMEI.",
    keywords: ["garantias", "serial", "imei", "reclamos", "reparacion", "reposicion"],
  },
  "/admin/catalogo": {
    groupId: "catalogo",
    groupTitle: "Catálogo",
    description: "Productos, variantes, medios R2, atributos y compatibilidad.",
    keywords: ["productos", "catalogo", "sku", "variantes", "medios", "ficha"],
  },
  "/admin/inventario": {
    groupId: "catalogo",
    groupTitle: "Catálogo",
    description: "Existencias, comprometidos, alertas y ajustes auditados por bodega.",
    keywords: ["stock", "existencias", "bodega", "colchon", "comprometido", "alertas"],
  },
  "/admin/categorias": {
    groupId: "catalogo",
    groupTitle: "Catálogo",
    description: "Árbol de categorías, subcategorías y marcas del catálogo.",
    keywords: ["categorias", "subcategorias", "marcas", "taxonomia", "catalogo"],
  },
  "/admin/precios": {
    groupId: "promociones",
    groupTitle: "Promociones",
    description: "Cupones de descuento, escalas mayoristas y paquetes promocionales.",
    keywords: ["promociones", "cupones", "descuentos", "mayorista", "bundles", "tarifas"],
  },
  "/admin/precios?vista=cupones": {
    groupId: "promociones",
    groupTitle: "Promociones",
    description: "Cupones promocionales, vigencias, topes y reglas de uso.",
    keywords: ["cupones", "promociones", "codigos", "descuentos", "ofertas"],
  },
  "/admin/precios?vista=mayoristas": {
    groupId: "promociones",
    groupTitle: "Promociones",
    description: "Escalas de precio por volumen para compras mayoristas.",
    keywords: ["mayoristas", "escalas", "volumen", "tarifas", "precios"],
  },
  "/admin/precios?vista=bundles": {
    groupId: "promociones",
    groupTitle: "Promociones",
    description: "Paquetes y combos promocionales con precio especial.",
    keywords: ["bundles", "paquetes", "combos", "promociones"],
  },
  "/admin/fidelizacion": {
    groupId: "promociones",
    groupTitle: "Promociones",
    description: "Puntos de lealtad, referidos y beneficios de clientes.",
    keywords: ["puntos", "referidos", "lealtad", "fidelizacion", "beneficios"],
  },
  "/admin/newsletter": {
    groupId: "marketing",
    groupTitle: "Marketing",
    description: "Suscriptores del boletín, consentimientos Ley 1581 y bajas RFC 8058.",
    keywords: ["newsletter", "boletin", "suscriptores", "club", "correo", "consentimiento"],
  },
  "/admin/segmentos": {
    groupId: "marketing",
    groupTitle: "Marketing",
    description: "Segmentación auditable con evidencia de consentimiento.",
    keywords: ["audiencias", "segmentos", "consentimiento", "filtros", "marketing"],
  },
  "/admin/lifecycle": {
    groupId: "marketing",
    groupTitle: "Marketing",
    description: "Recorridos automatizados de ciclo de vida y mensajes sellados.",
    keywords: ["journeys", "automatizacion", "ciclo de vida", "mensajes", "correos"],
  },
  "/admin/fidelizacion?seccion=CARTS": {
    groupId: "marketing",
    groupTitle: "Marketing",
    description: "Seguimiento y recuperación de carritos abandonados.",
    keywords: ["carritos abandonados", "recuperacion", "recordatorios", "checkout"],
  },
  "/admin/comunicaciones": {
    groupId: "marketing",
    groupTitle: "Marketing",
    description: "Plantillas transaccionales de correo y bajas RFC 8058.",
    keywords: ["emails", "plantillas", "resend", "correos", "comunicaciones"],
  },
  "/admin/logistica": {
    groupId: "logistica",
    groupTitle: "Logística y canales",
    description: "Alistamiento, empaque multi-bulto, guías, seriales y zonas de entrega propia.",
    keywords: ["envios", "guias", "seriales", "imei", "despacho", "flex", "bodega", "aveonline"],
  },
  "/admin/canales": {
    groupId: "logistica",
    groupTitle: "Logística y canales",
    description: "Mercado Libre MCO, publicaciones, ofertas y sincronización de órdenes.",
    keywords: ["mercado libre", "meli", "omnicanal", "mco", "publicaciones", "canales"],
  },
  "/admin/finanzas": {
    groupId: "finanzas",
    groupTitle: "Finanzas y fiscal",
    description: "Ingresos netos, WAC, margen, vigilancia 3.500 UVT y exportación CSV.",
    keywords: ["uvt", "margen", "wac", "ingresos", "finanzas", "reportes", "csv"],
  },
  "/admin/pagos": {
    groupId: "finanzas",
    groupTitle: "Finanzas y fiscal",
    description: "Wompi, transferencias, conciliación y bloqueos COD, crédito y reembolsos.",
    keywords: ["wompi", "cod", "contraentrega", "bloqueos", "transferencia", "credito", "cobros"],
  },
  "/admin/facturacion": {
    groupId: "finanzas",
    groupTitle: "Finanzas y fiscal",
    description: "Facturación electrónica DIAN UBL 2.1 y notas crédito.",
    keywords: ["dian", "facturas", "cufe", "notas credito", "ubl", "fiscal"],
  },
  "/admin/analitica-rfm": {
    groupId: "finanzas",
    groupTitle: "Finanzas y fiscal",
    description: "Recencia, frecuencia y LTV financiero neto en COP.",
    keywords: ["rfm", "ltv", "valor cliente", "analitica", "insights"],
  },
  "/admin/contenido": {
    groupId: "contenido",
    groupTitle: "Contenido",
    description: "Páginas CMS por bloques, versiones y programación.",
    keywords: ["cms", "paginas", "editorial", "bloques", "contenido"],
  },
  "/admin/contenido/medios": {
    groupId: "contenido",
    groupTitle: "Contenido",
    description: "Mediateca R2 validada y activos editoriales.",
    keywords: ["imagenes", "archivos", "r2", "galeria", "mediateca"],
  },
  "/admin/contenido/redirecciones": {
    groupId: "contenido",
    groupTitle: "Contenido",
    description: "Grafo auditado de redirecciones 301/302/307/308.",
    keywords: ["redirects", "redirecciones", "urls", "seo", "301"],
  },
  "/admin/configuracion": {
    groupId: "sistema",
    groupTitle: "Sistema y control",
    description: "Parámetros operativos, fiscales y de tienda.",
    keywords: ["ajustes", "settings", "impuestos", "regimen", "configuracion"],
  },
  "/admin/integraciones": {
    groupId: "sistema",
    groupTitle: "Sistema y control",
    description: "Bóveda AES-256-GCM, feeds Merchant/Meta y CAPI.",
    keywords: ["boveda", "credenciales", "meta", "capi", "feeds", "wompi", "integraciones"],
  },
  "/admin/usuarios": {
    groupId: "sistema",
    groupTitle: "Sistema y control",
    description: "Administradores, invitaciones, roles y anillos RBAC.",
    keywords: ["rbac", "roles", "invitaciones", "operadores", "equipo", "usuarios"],
  },
  "/admin/seguridad": {
    groupId: "sistema",
    groupTitle: "Sistema y control",
    description: "Autenticador TOTP aal2, códigos de recuperación y sesiones.",
    keywords: ["mfa", "totp", "sesiones", "step-up", "recuperacion", "seguridad"],
  },
  "/admin/auditoria": {
    groupId: "sistema",
    groupTitle: "Sistema y control",
    description: "Registro inmutable de acciones administrativas y selfDealing.",
    keywords: ["logs", "trazabilidad", "eventos", "cumplimiento", "auditoria"],
  },
  "/admin/salud": {
    groupId: "sistema",
    groupTitle: "Sistema y control",
    description: "Salud operativa agregada, respaldos GPG R2 y simulacros DR.",
    keywords: ["backups", "respaldos", "dr", "recuperacion", "monitoreo", "estado"],
  },
  "/admin/ayuda": {
    groupId: "sistema",
    groupTitle: "Sistema y control",
    description: "Guías operativas por área, matriz RBAC de 8 roles y novedades del equipo.",
    keywords: ["ayuda", "playbooks", "novedades", "rbac", "roles", "guias"],
  },
};

function normalizeAdminPathname(pathname: string): string {
  return pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
}

function splitHrefParts(href: string): {
  readonly path: string;
  readonly query: URLSearchParams | null;
} {
  const queryIndex = href.indexOf("?");
  if (queryIndex === -1) {
    return { path: normalizeAdminPathname(href), query: null };
  }
  return {
    path: normalizeAdminPathname(href.slice(0, queryIndex)),
    query: new URLSearchParams(href.slice(queryIndex + 1)),
  };
}

function expandSidebarItems(items: readonly AdminNavItem[]): readonly AdminNavItem[] {
  const expanded: AdminNavItem[] = [];
  for (const item of items) {
    if (item.href === "/admin/posventa") {
      expanded.push(
        { href: "/admin/posventa?tipo=TICKETS", label: "Soporte y PQR" },
        { href: "/admin/posventa?tipo=RETURNS", label: "Retractos y cambios" },
        { href: "/admin/posventa?tipo=WARRANTIES", label: "Garantías por serial" },
      );
      continue;
    }
    if (item.href === "/admin/precios") {
      expanded.push(
        { href: "/admin/precios?vista=cupones", label: "Cupones" },
        { href: "/admin/precios?vista=mayoristas", label: "Escalas mayoristas" },
        { href: "/admin/precios?vista=bundles", label: "Paquetes y bundles" },
      );
      continue;
    }
    if (item.href === "/admin/fidelizacion") {
      expanded.push(item, {
        href: "/admin/fidelizacion?seccion=CARTS",
        label: "Carritos abandonados",
      });
      continue;
    }
    expanded.push(item);
  }
  return expanded;
}

export function isAdminNavItemActive(
  pathname: string,
  href: string,
  allHrefs: readonly string[],
  search = "",
): boolean {
  const normalizedPath = normalizeAdminPathname(pathname);
  const { path: normalizedHref, query: targetQuery } = splitHrefParts(href);
  const currentQuery = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);

  if (targetQuery) {
    if (normalizedHref === "/admin/precios") {
      const targetVista = targetQuery.get("vista");
      if (normalizedPath === "/admin/precios") {
        const currentVista = currentQuery.get("vista") ?? "mayoristas";
        return targetVista === currentVista;
      }
      if (targetVista && normalizedPath.startsWith(`/admin/precios/${targetVista}/`)) {
        return true;
      }
      if (normalizedPath === "/admin/precios/nuevo") {
        const currentTipo = currentQuery.get("tipo") ?? "mayoristas";
        return targetVista === currentTipo;
      }
      return false;
    }
    if (normalizedHref === "/admin/posventa") {
      if (normalizedPath !== "/admin/posventa") return false;
      const currentTipo = currentQuery.get("tipo");
      if (!currentTipo) return targetQuery.get("tipo") === "TICKETS";
      return currentTipo === targetQuery.get("tipo");
    }
    if (normalizedPath !== normalizedHref) return false;
    for (const [key, value] of targetQuery.entries()) {
      if (currentQuery.get(key) !== value) return false;
    }
    return true;
  }

  if (normalizedHref === "/admin/fidelizacion" && currentQuery.get("seccion") === "CARTS") {
    return false;
  }

  if (normalizedPath === normalizedHref) return true;
  if (normalizedHref === "/admin") return false;
  if (!normalizedPath.startsWith(`${normalizedHref}/`)) return false;
  return !allHrefs.some((other) => {
    const { path: normalizedOther, query: otherQuery } = splitHrefParts(other);
    if (otherQuery) return false;
    return (
      normalizedOther !== normalizedHref &&
      normalizedOther.length > normalizedHref.length &&
      (normalizedPath === normalizedOther || normalizedPath.startsWith(`${normalizedOther}/`))
    );
  });
}

const hrefDisplayOrder = new Map(
  Object.keys(itemMetadataByHref).map((href, index) => [href, index]),
);

function bucketItemsIntoGroups(items: readonly AdminNavItem[]): SplitAdminNavigation {
  const pinned: AdminNavItem[] = [];
  const buckets = new Map<string, AdminNavItem[]>();
  const otherItems: AdminNavItem[] = [];

  for (const item of items) {
    const meta = itemMetadataByHref[item.href];
    if (!meta) {
      otherItems.push(item);
      continue;
    }
    if (meta.pinned) {
      pinned.push(item);
      continue;
    }
    const bucket = buckets.get(meta.groupId);
    if (bucket) {
      bucket.push(item);
    } else {
      buckets.set(meta.groupId, [item]);
    }
  }

  const byDisplayOrder = (a: AdminNavItem, b: AdminNavItem) =>
    (hrefDisplayOrder.get(a.href) ?? Number.MAX_SAFE_INTEGER) -
    (hrefDisplayOrder.get(b.href) ?? Number.MAX_SAFE_INTEGER);

  pinned.sort(byDisplayOrder);

  const groups: AdminNavGroup[] = [];
  for (const group of groupOrder) {
    const groupItems = buckets.get(group.id);
    if (groupItems && groupItems.length > 0) {
      groupItems.sort(byDisplayOrder);
      groups.push({ id: group.id, title: group.title, items: groupItems });
    }
  }

  if (otherItems.length > 0) {
    groups.push({ id: "otros", title: "Otros módulos", items: otherItems });
  }

  return { pinned, groups };
}

export function splitAdminNavigation(items: readonly AdminNavItem[]): SplitAdminNavigation {
  return bucketItemsIntoGroups(expandSidebarItems(items));
}

export function groupAdminNavigation(items: readonly AdminNavItem[]): readonly AdminNavGroup[] {
  const { pinned, groups } = bucketItemsIntoGroups(items);
  if (pinned.length === 0) return groups;
  return [{ id: "principal", title: "Principal", items: pinned }, ...groups];
}

export function resolveActiveAdminNavGroupId(
  pathname: string | null,
  items: readonly AdminNavItem[],
  search = "",
): string | null {
  if (!pathname) return null;
  const normalizedPath = normalizeAdminPathname(pathname);
  const expanded = expandSidebarItems(items);
  const allHrefs = expanded.map((item) => item.href);
  const active = expanded.find((item) =>
    isAdminNavItemActive(normalizedPath, item.href, allHrefs, search),
  );
  if (!active) return null;
  const meta = getAdminNavMetadata(active.href);
  if (meta.pinned) return null;
  return meta.groupId;
}

export function getAdminNavMetadata(href: string): AdminNavMetadata {
  return (
    itemMetadataByHref[href] ?? {
      groupId: "otros",
      groupTitle: "Administración",
      description: "Módulo administrativo autorizado.",
      keywords: [],
    }
  );
}

export function normalizeAdminSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function resolveAdminBreadcrumb(
  pathname: string | null,
  items: readonly AdminNavItem[],
): {
  readonly groupTitle: string | null;
  readonly itemLabel: string;
  readonly itemHref: string | null;
  readonly subLabel: string | null;
} {
  if (!pathname) {
    return { groupTitle: null, itemLabel: "Dashboard", itemHref: "/admin", subLabel: null };
  }
  const normalizedPath = normalizeAdminPathname(pathname);
  const allHrefs = items.map((item) => item.href);
  const active = items.find((item) => isAdminNavItemActive(normalizedPath, item.href, allHrefs));
  if (!active) {
    return { groupTitle: "Administración", itemLabel: "Sección", itemHref: null, subLabel: null };
  }
  const meta = getAdminNavMetadata(active.href);
  let subLabel: string | null = null;
  if (normalizedPath !== active.href && normalizedPath.startsWith(`${active.href}/`)) {
    const remainder = normalizedPath.slice(active.href.length + 1);
    if (remainder === "nuevo") {
      subLabel = "Nuevo registro";
    } else if (remainder.startsWith("cupones/")) {
      subLabel = "Detalle de cupón";
    } else if (remainder.startsWith("mayoristas/")) {
      subLabel = "Detalle mayorista";
    } else if (remainder.startsWith("bundles/")) {
      subLabel = "Detalle de paquete";
    } else if (remainder.length > 0) {
      subLabel = "Detalle";
    }
  }
  return {
    groupTitle: meta.pinned ? null : meta.groupTitle,
    itemLabel: active.label,
    itemHref: active.href,
    subLabel,
  };
}
