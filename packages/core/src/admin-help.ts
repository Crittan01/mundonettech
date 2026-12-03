import {
  adminNavigation,
  adminPermissions,
  adminRing,
  adminRoles,
  hasAdminPermission,
  type AdminRoleValue,
} from "./rbac.js";
import { adminModuleGuides } from "./admin-help/modules.js";
import { adminRolePlaybooks } from "./admin-help/playbooks.js";
import { adminQuickRules, adminRoleOnboardings } from "./admin-help/roles.js";
import type {
  AdminContextualHelpEntry,
  AdminGlossaryEntry,
  AdminHelpArea,
  AdminHelpGuide,
  AdminHelpProcedure,
  AdminInteractiveStep,
  AdminModuleGuide,
  AdminQuickRule,
  AdminRoleMatrixRow,
  AdminRoleOnboarding,
  AdminRolePlaybook,
} from "./admin-help/types.js";

export * from "./admin-help/types.js";
export { adminModuleGuides } from "./admin-help/modules.js";
export { adminRolePlaybooks } from "./admin-help/playbooks.js";
export {
  adminKeyboardShortcuts,
  adminQuickRules,
  adminRoleOnboardings,
  getRoleDetailMatrix,
} from "./admin-help/roles.js";

export const adminHelpAreaLabels: Readonly<Record<AdminHelpArea, string>> = {
  operacion: "Dashboard y operación",
  comercial: "Comercial y catálogo",
  pedidos: "Pedidos, envíos y posventa",
  clientes: "Clientes, CRM y crecimiento",
  finanzas: "Finanzas, canales y facturación",
  sistema: "Contenido, configuración y gobierno",
};

export function normalizeHelpQuery(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function getOnboardingForRole(role: AdminRoleValue): AdminRoleOnboarding {
  return adminRoleOnboardings[role];
}

export function canRoleWriteModule(guide: AdminModuleGuide, role: AdminRoleValue): boolean {
  if (guide.writePermission === null) return false;
  return hasAdminPermission(role, guide.writePermission);
}

export function getModuleGuidesForRole(role: AdminRoleValue): readonly AdminModuleGuide[] {
  const allowedHrefs = new Set<string>(adminNavigation(role).map((item) => item.href));
  return adminModuleGuides.filter((guide) => allowedHrefs.has(guide.route));
}

export function getModuleGuideById(guideId: string, role: AdminRoleValue): AdminModuleGuide | null {
  return getModuleGuidesForRole(role).find((guide) => guide.id === guideId) ?? null;
}

export function getModuleGuideByPathname(
  pathname: string,
  role: AdminRoleValue,
): AdminModuleGuide | null {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname || "/admin";
  const allowed = getModuleGuidesForRole(role);
  const exact = allowed.find((guide) => guide.route === normalized);
  if (exact) return exact;
  const prefixMatches = allowed
    .filter((guide) => guide.route !== "/admin" && normalized.startsWith(`${guide.route}/`))
    .sort((a, b) => b.route.length - a.route.length);
  return prefixMatches[0] ?? allowed.find((guide) => guide.route === "/admin") ?? null;
}

export function getModuleProceduresForRole(
  guide: AdminModuleGuide,
  role: AdminRoleValue,
): readonly AdminHelpProcedure[] {
  const canWrite = canRoleWriteModule(guide, role);
  const filtered = guide.procedures.filter((proc) => !proc.requiresWrite || canWrite);
  if (filtered.length > 0) return filtered;
  return [
    {
      id: `${guide.id}-consulta-lectura`,
      title: `Consultar y verificar información en ${guide.title}`,
      goal: `Operar ${guide.title} en modo lectura segura según los permisos de tu rol.`,
      steps: [
        `Abre ${guide.route} y utiliza los filtros superiores para ubicar los registros relevantes.`,
        ...guide.checklist,
      ],
      expected: "Verificas el estado operativo sin alterar datos restringidos a otros roles.",
    },
  ];
}

export function getPlaybooksForRole(role: AdminRoleValue): readonly AdminRolePlaybook[] {
  return adminRolePlaybooks.filter((playbook) => playbook.roles.includes(role));
}

export function getPlaybookById(
  playbookId: string,
  role: AdminRoleValue,
): AdminRolePlaybook | null {
  return getPlaybooksForRole(role).find((playbook) => playbook.id === playbookId) ?? null;
}

export function getQuickRulesForRole(role: AdminRoleValue): readonly AdminQuickRule[] {
  return adminQuickRules.filter(
    (rule) => rule.requiredPermission === null || hasAdminPermission(role, rule.requiredPermission),
  );
}

export function getConsolidatedGlossaryForRole(
  role: AdminRoleValue,
): readonly AdminGlossaryEntry[] {
  const byTerm = new Map<
    string,
    {
      term: string;
      definition: string;
      sources: Array<{ guideId: string; guideTitle: string; route: string }>;
    }
  >();
  for (const guide of getModuleGuidesForRole(role)) {
    for (const concept of guide.concepts) {
      const key = normalizeHelpQuery(concept.term);
      const existing = byTerm.get(key);
      if (existing) {
        if (!existing.sources.some((s) => s.guideId === guide.id)) {
          existing.sources.push({ guideId: guide.id, guideTitle: guide.title, route: guide.route });
        }
      } else {
        byTerm.set(key, {
          term: concept.term,
          definition: concept.definition,
          sources: [{ guideId: guide.id, guideTitle: guide.title, route: guide.route }],
        });
      }
    }
  }
  return [...byTerm.values()].sort((a, b) => a.term.localeCompare(b.term, "es-CO"));
}

export function buildInteractiveSteps(
  target: AdminRoleOnboarding | AdminRolePlaybook | AdminModuleGuide,
  role: AdminRoleValue,
): readonly AdminInteractiveStep[] {
  if ("routineBlocks" in target) {
    return target.steps;
  }
  if ("trigger" in target) {
    const allowedRoutes = new Set<string>(adminNavigation(role).map((item) => item.href));
    return target.steps.map((step) => {
      const isOwner = step.ownerRoles.includes(role);
      const canOpen = allowedRoutes.has(step.route);
      return {
        id: step.id,
        title: `${step.title} (${step.moduleLabel})`,
        body: `${isOwner ? "Te corresponde ejecutar este paso: " : "Paso ejecutado por otro equipo (conócelo para coordinar): "}${step.action} Verificación: ${step.verification}`,
        ...(canOpen ? { href: step.route, hrefLabel: `Abrir ${step.moduleLabel}` } : {}),
        ...(step.gateBadge ? { gateBadge: step.gateBadge } : {}),
      };
    });
  }
  const canWrite = canRoleWriteModule(target, role);
  const procedures = getModuleProceduresForRole(target, role);
  const steps: AdminInteractiveStep[] = [
    {
      id: `${target.id}-proposito`,
      title: `Qué controla ${target.title}`,
      body: `${target.purpose} Acceso para tu rol: ${canWrite ? "Lectura y operación con escritura." : "Consulta en solo lectura."}`,
      href: target.route,
      hrefLabel: `Abrir ${target.title}`,
      ...(target.requiresStepUpMfa && (target.writePermission === null || canWrite)
        ? { gateBadge: "Step-up MFA ≤ 10 min" }
        : {}),
    },
  ];
  for (const proc of procedures) {
    steps.push({
      id: proc.id,
      title: proc.title,
      body: `${proc.steps.join(" ")} Resultado esperado: ${proc.expected}`,
      href: target.route,
      hrefLabel: `Practicar en ${target.title}`,
      ...(proc.requiresWrite && target.requiresStepUpMfa ? { gateBadge: "Requiere MFA" } : {}),
    });
  }
  steps.push({
    id: `${target.id}-seguridad`,
    title: "Qué cuidar y qué NO tocar",
    body: `${target.cautions.join(" ")} Evita: ${target.dontTouch.join(" ")}`,
    gateBadge: "Control operativo",
  });
  return steps;
}

const allKnownGuideVersions = new Map<string, number>([
  ...Object.values(adminRoleOnboardings).map((item) => [item.id, item.version] as const),
  ...adminRolePlaybooks.map((item) => [item.id, item.version] as const),
  ...adminModuleGuides.map((item) => [item.id, item.version] as const),
]);

export function isValidHelpGuideId(guideId: string): boolean {
  return allKnownGuideVersions.has(guideId);
}

export function getHelpGuideVersion(guideId: string): number | null {
  return allKnownGuideVersions.get(guideId) ?? null;
}

export function getHelpGuideMaxStepForRole(guideId: string, role: AdminRoleValue): number | null {
  const onboarding = getOnboardingForRole(role);
  if (onboarding.id === guideId) {
    return Math.max(0, onboarding.steps.length - 1);
  }
  const playbook = getPlaybookById(guideId, role);
  if (playbook) {
    return Math.max(0, buildInteractiveSteps(playbook, role).length - 1);
  }
  const moduleGuide = getModuleGuideById(guideId, role);
  if (moduleGuide) {
    return Math.max(0, buildInteractiveSteps(moduleGuide, role).length - 1);
  }
  return null;
}

// Legacy P6 exports preserved for backwards compatibility across existing tests and consumers
export const adminHelpGuides: readonly AdminHelpGuide[] = adminRolePlaybooks.map((playbook) => ({
  id: playbook.id === "flujo-catalogo-y-stock-wac" ? "playbook-catalogo-stock-wac" : playbook.id,
  area: playbook.area,
  title: playbook.title,
  summary: playbook.summary,
  routeHref: playbook.steps[0]?.route ?? "/admin",
  requiredPermission:
    adminModuleGuides.find((mod) => mod.route === (playbook.steps[0]?.route ?? "/admin"))
      ?.readPermission ?? "dashboard:read",
  requiresStepUpMfa: true,
  steps: playbook.steps.map((step) => `${step.title} (${step.route}): ${step.action}`),
  securityNotes: [...playbook.dontTouch],
  keywords: playbook.keywords,
}));

export const adminContextualHelpByPrefix: readonly AdminContextualHelpEntry[] = [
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
    relatedGuideId: "flujo-apertura-y-cierre-turno",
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
    relatedGuideId: "flujo-catalogo-y-stock-wac",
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
    relatedGuideId: "flujo-catalogo-y-stock-wac",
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
    relatedGuideId: "flujo-pedido-pago-y-despacho-serial",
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
    relatedGuideId: "flujo-crm-fidelizacion-y-recuperacion",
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
    relatedGuideId: "flujo-venta-corporativa-b2b",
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
    relatedGuideId: "flujo-cms-live-edit-y-privacidad",
  },
  ...adminModuleGuides
    .filter((mod) => mod.route !== "/admin")
    .map((mod) => ({
      routePrefix: mod.route,
      area: mod.area,
      title: mod.title,
      purpose: mod.purpose,
      requiresStepUpMfa: mod.requiresStepUpMfa,
      requiredPermission: mod.readPermission,
      checklist: mod.checklist,
      securityTip:
        mod.cautions[0] ?? mod.dontTouch[0] ?? "Operación protegida por RBAC y MFA aal2.",
      relatedGuideId: mod.relatedPlaybookIds[0] ?? "flujo-apertura-y-cierre-turno",
    })),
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
    relatedGuideId: "flujo-apertura-y-cierre-turno",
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
