export const adminRoles = [
  "SUPERADMIN",
  "OPERATIONS_MANAGER",
  "STORE_MANAGER",
  "INVENTORY_BUYER",
  "FULFILLMENT",
  "CUSTOMER_SUPPORT",
  "FINANCE_ANALYST",
  "CMS_EDITOR",
] as const;

export type AdminRoleValue = (typeof adminRoles)[number];
export type AdminRing = 1 | 2 | 3;
export const adminPermissions = [
  "dashboard:read",
  "orders:read",
  "postsale:read",
  "postsale:write",
  "crm:read",
  "crm:write",
  "crm:merge",
  "crm:suppress",
  "b2b:read",
  "b2b:write",
  "reviews:read",
  "reviews:write",
  "finance:read",
  "users:read",
  "users:write",
  "security:read_own",
  "security:write_own",
  "audit:read",
  "catalog:read",
  "catalog:write",
  "content:read",
  "content:write",
  "settings:read",
  "settings:write",
  "pricing:read",
  "pricing:write",
  "sales:read",
  "sales:write",
  "integrations:read",
  "integrations:write",
  "payments:read",
  "payments:write",
  "fulfillment:read",
  "fulfillment:write",
  "communications:read",
  "communications:write",
  "invoices:read",
  "invoices:write",
] as const;
export type AdminPermission = (typeof adminPermissions)[number];

const rings: Readonly<Record<AdminRoleValue, AdminRing>> = {
  SUPERADMIN: 1,
  OPERATIONS_MANAGER: 1,
  STORE_MANAGER: 2,
  INVENTORY_BUYER: 2,
  FINANCE_ANALYST: 2,
  FULFILLMENT: 3,
  CUSTOMER_SUPPORT: 3,
  CMS_EDITOR: 3,
};

const catalogReaders = [
  "SUPERADMIN",
  "OPERATIONS_MANAGER",
  "STORE_MANAGER",
  "INVENTORY_BUYER",
  "CMS_EDITOR",
] as const satisfies readonly AdminRoleValue[];
const catalogWriters = [
  "SUPERADMIN",
  "OPERATIONS_MANAGER",
  "STORE_MANAGER",
  "INVENTORY_BUYER",
] as const satisfies readonly AdminRoleValue[];
const contentReaders = [
  "SUPERADMIN",
  "OPERATIONS_MANAGER",
  "STORE_MANAGER",
  "CMS_EDITOR",
] as const satisfies readonly AdminRoleValue[];
const contentWriters = contentReaders;
const settingsReaders = [
  "SUPERADMIN",
  "OPERATIONS_MANAGER",
  "STORE_MANAGER",
  "FINANCE_ANALYST",
] as const satisfies readonly AdminRoleValue[];
const settingsWriters = [
  "SUPERADMIN",
  "OPERATIONS_MANAGER",
  "STORE_MANAGER",
] as const satisfies readonly AdminRoleValue[];
const pricingReaders = [
  "SUPERADMIN",
  "OPERATIONS_MANAGER",
  "STORE_MANAGER",
  "INVENTORY_BUYER",
  "FINANCE_ANALYST",
] as const satisfies readonly AdminRoleValue[];
const pricingWriters = [
  "SUPERADMIN",
  "OPERATIONS_MANAGER",
  "STORE_MANAGER",
] as const satisfies readonly AdminRoleValue[];
const salesReaders = [
  "SUPERADMIN",
  "OPERATIONS_MANAGER",
  "STORE_MANAGER",
  "CUSTOMER_SUPPORT",
] as const satisfies readonly AdminRoleValue[];
const salesWriters = salesReaders;
const orderReaders = [
  "SUPERADMIN",
  "OPERATIONS_MANAGER",
  "STORE_MANAGER",
  "INVENTORY_BUYER",
  "FULFILLMENT",
  "CUSTOMER_SUPPORT",
  "FINANCE_ANALYST",
] as const satisfies readonly AdminRoleValue[];
const postsaleWriters = [
  "SUPERADMIN",
  "OPERATIONS_MANAGER",
  "STORE_MANAGER",
  "CUSTOMER_SUPPORT",
] as const satisfies readonly AdminRoleValue[];
const crmReaders = [
  "SUPERADMIN",
  "OPERATIONS_MANAGER",
  "STORE_MANAGER",
  "CUSTOMER_SUPPORT",
  "FINANCE_ANALYST",
] as const satisfies readonly AdminRoleValue[];
const crmWriters = postsaleWriters;
const crmSensitiveWriters = [
  "SUPERADMIN",
  "OPERATIONS_MANAGER",
] as const satisfies readonly AdminRoleValue[];
const reviewReaders = [...orderReaders, "CMS_EDITOR"] as const satisfies readonly AdminRoleValue[];
const reviewWriters = [
  ...postsaleWriters,
  "CMS_EDITOR",
] as const satisfies readonly AdminRoleValue[];
const integrationReaders = [
  "SUPERADMIN",
  "OPERATIONS_MANAGER",
  "FINANCE_ANALYST",
] as const satisfies readonly AdminRoleValue[];
const integrationWriters = [
  "SUPERADMIN",
  "OPERATIONS_MANAGER",
] as const satisfies readonly AdminRoleValue[];
const paymentReaders = [
  "SUPERADMIN",
  "OPERATIONS_MANAGER",
  "STORE_MANAGER",
  "CUSTOMER_SUPPORT",
  "FINANCE_ANALYST",
] as const satisfies readonly AdminRoleValue[];
const paymentWriters = integrationReaders;
const fulfillmentReaders = [
  "SUPERADMIN",
  "OPERATIONS_MANAGER",
  "STORE_MANAGER",
  "INVENTORY_BUYER",
  "FULFILLMENT",
  "CUSTOMER_SUPPORT",
] as const satisfies readonly AdminRoleValue[];
const fulfillmentWriters = [
  "SUPERADMIN",
  "OPERATIONS_MANAGER",
  "STORE_MANAGER",
  "FULFILLMENT",
] as const satisfies readonly AdminRoleValue[];
const communicationReaders = [
  "SUPERADMIN",
  "OPERATIONS_MANAGER",
  "STORE_MANAGER",
  "CUSTOMER_SUPPORT",
] as const satisfies readonly AdminRoleValue[];
const communicationWriters = [
  "SUPERADMIN",
  "OPERATIONS_MANAGER",
  "STORE_MANAGER",
] as const satisfies readonly AdminRoleValue[];
const invoiceReaders = [
  "SUPERADMIN",
  "OPERATIONS_MANAGER",
  "STORE_MANAGER",
  "CUSTOMER_SUPPORT",
  "FINANCE_ANALYST",
] as const satisfies readonly AdminRoleValue[];
const invoiceWriters = [
  "SUPERADMIN",
  "OPERATIONS_MANAGER",
  "FINANCE_ANALYST",
] as const satisfies readonly AdminRoleValue[];

const permissions: Readonly<Record<AdminPermission, readonly AdminRoleValue[]>> = {
  "dashboard:read": adminRoles,
  "orders:read": orderReaders,
  "postsale:read": orderReaders,
  "postsale:write": postsaleWriters,
  "crm:read": crmReaders,
  "crm:write": crmWriters,
  "crm:merge": crmSensitiveWriters,
  "crm:suppress": crmSensitiveWriters,
  "b2b:read": crmReaders,
  "b2b:write": pricingWriters,
  "reviews:read": reviewReaders,
  "reviews:write": reviewWriters,
  "finance:read": integrationReaders,
  "users:read": ["SUPERADMIN", "OPERATIONS_MANAGER"],
  "users:write": ["SUPERADMIN", "OPERATIONS_MANAGER"],
  "security:read_own": adminRoles,
  "security:write_own": adminRoles,
  "audit:read": ["SUPERADMIN", "OPERATIONS_MANAGER", "FINANCE_ANALYST"],
  "catalog:read": catalogReaders,
  "catalog:write": catalogWriters,
  "content:read": contentReaders,
  "content:write": contentWriters,
  "settings:read": settingsReaders,
  "settings:write": settingsWriters,
  "pricing:read": pricingReaders,
  "pricing:write": pricingWriters,
  "sales:read": salesReaders,
  "sales:write": salesWriters,
  "integrations:read": integrationReaders,
  "integrations:write": integrationWriters,
  "payments:read": paymentReaders,
  "payments:write": paymentWriters,
  "fulfillment:read": fulfillmentReaders,
  "fulfillment:write": fulfillmentWriters,
  "communications:read": communicationReaders,
  "communications:write": communicationWriters,
  "invoices:read": invoiceReaders,
  "invoices:write": invoiceWriters,
};

export function isAdminRole(value: unknown): value is AdminRoleValue {
  return typeof value === "string" && adminRoles.includes(value as AdminRoleValue);
}

export function adminRing(role: AdminRoleValue): AdminRing {
  return rings[role];
}

export function hasAdminPermission(role: AdminRoleValue, permission: AdminPermission): boolean {
  return permissions[permission].includes(role);
}

export function canAssignAdminRole(actorRole: AdminRoleValue, targetRole: AdminRoleValue): boolean {
  if (actorRole === "SUPERADMIN") return true;
  return actorRole === "OPERATIONS_MANAGER" && adminRing(targetRole) !== 1;
}

const deliveryZoneManagers: readonly AdminRoleValue[] = [
  "SUPERADMIN",
  "OPERATIONS_MANAGER",
  "STORE_MANAGER",
];

export function canManageDeliveryZones(role: AdminRoleValue): boolean {
  return deliveryZoneManagers.includes(role);
}

export function adminNavigation(role: AdminRoleValue): readonly {
  href:
    | "/admin"
    | "/admin/hoy"
    | "/admin/notificaciones"
    | "/admin/pedidos"
    | "/admin/soporte"
    | "/admin/retractos"
    | "/admin/garantias"
    | "/admin/crm"
    | "/admin/newsletter"
    | "/admin/fidelizacion"
    | "/admin/carritos-abandonados"
    | "/admin/segmentos"
    | "/admin/lifecycle"
    | "/admin/analitica-rfm"
    | "/admin/b2b"
    | "/admin/resenas"
    | "/admin/finanzas"
    | "/admin/catalogo"
    | "/admin/inventario"
    | "/admin/categorias"
    | "/admin/cupones"
    | "/admin/mayorista"
    | "/admin/paquetes"
    | "/admin/venta-asistida"
    | "/admin/integraciones"
    | "/admin/canales"
    | "/admin/pagos"
    | "/admin/logistica"
    | "/admin/comunicaciones"
    | "/admin/facturacion"
    | "/admin/paginas"
    | "/admin/medios"
    | "/admin/redirecciones"
    | "/admin/configuracion"
    | "/admin/usuarios"
    | "/admin/seguridad"
    | "/admin/auditoria"
    | "/admin/salud"
    | "/admin/ayuda";
  label: string;
}[] {
  return [
    { href: "/admin", label: "Dashboard" },
    { href: "/admin/hoy", label: "Bandeja de hoy" },
    { href: "/admin/notificaciones", label: "Notificaciones" },
    ...(hasAdminPermission(role, "orders:read")
      ? [{ href: "/admin/pedidos" as const, label: "Pedidos" }]
      : []),
    ...(hasAdminPermission(role, "postsale:read")
      ? [
          { href: "/admin/soporte" as const, label: "Soporte y PQR" },
          { href: "/admin/retractos" as const, label: "Retractos y cambios" },
          { href: "/admin/garantias" as const, label: "Garantías por serial" },
        ]
      : []),
    ...(hasAdminPermission(role, "crm:read")
      ? [
          { href: "/admin/crm" as const, label: "Clientes (CRM 360)" },
          { href: "/admin/newsletter" as const, label: "Suscriptores" },
          { href: "/admin/fidelizacion" as const, label: "Fidelización" },
          { href: "/admin/carritos-abandonados" as const, label: "Carritos abandonados" },
          { href: "/admin/segmentos" as const, label: "Segmentos" },
          { href: "/admin/lifecycle" as const, label: "Ciclo de vida" },
        ]
      : []),
    ...(hasAdminPermission(role, "b2b:read")
      ? [{ href: "/admin/b2b" as const, label: "Canal B2B" }]
      : []),
    ...(hasAdminPermission(role, "reviews:read")
      ? [{ href: "/admin/resenas" as const, label: "Reseñas" }]
      : []),
    ...(hasAdminPermission(role, "finance:read")
      ? [
          { href: "/admin/finanzas" as const, label: "Resumen y UVT" },
          { href: "/admin/analitica-rfm" as const, label: "Analítica RFM" },
        ]
      : []),
    ...(hasAdminPermission(role, "catalog:read")
      ? [
          { href: "/admin/catalogo" as const, label: "Productos" },
          { href: "/admin/inventario" as const, label: "Inventario" },
          { href: "/admin/categorias" as const, label: "Categorías y marcas" },
        ]
      : []),
    ...(hasAdminPermission(role, "pricing:read")
      ? [
          { href: "/admin/cupones" as const, label: "Cupones" },
          { href: "/admin/mayorista" as const, label: "Escalas mayoristas" },
          { href: "/admin/paquetes" as const, label: "Paquetes y bundles" },
        ]
      : []),
    ...(hasAdminPermission(role, "sales:read")
      ? [{ href: "/admin/venta-asistida" as const, label: "Venta asistida" }]
      : []),
    ...(hasAdminPermission(role, "integrations:read")
      ? [
          { href: "/admin/integraciones" as const, label: "Integraciones" },
          { href: "/admin/canales" as const, label: "Mercado Libre MCO" },
        ]
      : []),
    ...(hasAdminPermission(role, "payments:read")
      ? [{ href: "/admin/pagos" as const, label: "Pagos y COD" }]
      : []),
    ...(hasAdminPermission(role, "fulfillment:read")
      ? [{ href: "/admin/logistica" as const, label: "Logística y envíos" }]
      : []),
    ...(hasAdminPermission(role, "communications:read")
      ? [{ href: "/admin/comunicaciones" as const, label: "Comunicaciones" }]
      : []),
    ...(hasAdminPermission(role, "invoices:read")
      ? [{ href: "/admin/facturacion" as const, label: "Facturación DIAN" }]
      : []),
    ...(hasAdminPermission(role, "content:read")
      ? [
          { href: "/admin/paginas" as const, label: "Páginas CMS" },
          { href: "/admin/medios" as const, label: "Mediateca" },
          { href: "/admin/redirecciones" as const, label: "Redirecciones SEO" },
        ]
      : []),
    ...(hasAdminPermission(role, "settings:read")
      ? [{ href: "/admin/configuracion" as const, label: "Configuración" }]
      : []),
    ...(hasAdminPermission(role, "users:read")
      ? [{ href: "/admin/usuarios" as const, label: "Usuarios" }]
      : []),
    { href: "/admin/seguridad", label: "Seguridad" },
    ...(hasAdminPermission(role, "audit:read")
      ? [
          { href: "/admin/auditoria" as const, label: "Auditoría" },
          { href: "/admin/salud" as const, label: "Salud y respaldos" },
        ]
      : []),
    { href: "/admin/ayuda", label: "Ayuda y novedades" },
  ];
}
