import type { AdminPermission, AdminRing, AdminRoleValue } from "../rbac.js";

export type AdminHelpArea =
  "operacion" | "comercial" | "pedidos" | "clientes" | "finanzas" | "sistema";

export type AdminHelpCenterTab = "dia-1" | "flujos" | "modulos" | "referencia" | "novedades";

export type AdminHelpGroupId =
  | "principal"
  | "ventas"
  | "servicio"
  | "catalogo"
  | "promociones"
  | "marketing"
  | "logistica"
  | "finanzas"
  | "contenido"
  | "sistema";

export interface AdminHelpConcept {
  readonly term: string;
  readonly definition: string;
}

export interface AdminHelpProcedure {
  readonly id: string;
  readonly title: string;
  readonly goal: string;
  readonly requiresWrite?: boolean;
  readonly steps: readonly string[];
  readonly expected: string;
}

export interface AdminHelpFaq {
  readonly question: string;
  readonly answer: string;
}

export interface AdminModuleGuide {
  readonly id: string;
  readonly route: string;
  readonly title: string;
  readonly groupId: AdminHelpGroupId;
  readonly groupTitle: string;
  readonly area: AdminHelpArea;
  readonly readPermission: AdminPermission | null;
  readonly writePermission: AdminPermission | null;
  readonly requiresStepUpMfa: boolean;
  readonly summary: string;
  readonly purpose: string;
  readonly whenToUse: readonly string[];
  readonly concepts: readonly AdminHelpConcept[];
  readonly procedures: readonly AdminHelpProcedure[];
  readonly cautions: readonly string[];
  readonly dontTouch: readonly string[];
  readonly checklist: readonly string[];
  readonly faqs: readonly AdminHelpFaq[];
  readonly relatedModuleIds: readonly string[];
  readonly relatedPlaybookIds: readonly string[];
  readonly keywords: readonly string[];
  readonly version: number;
}

export interface AdminPlaybookStep {
  readonly id: string;
  readonly title: string;
  readonly route: string;
  readonly moduleLabel: string;
  readonly ownerRoles: readonly AdminRoleValue[];
  readonly action: string;
  readonly verification: string;
  readonly gateBadge?: string;
}

export interface AdminRolePlaybook {
  readonly id: string;
  readonly title: string;
  readonly area: AdminHelpArea;
  readonly summary: string;
  readonly trigger: string;
  readonly durationHint: string;
  readonly roles: readonly AdminRoleValue[];
  readonly steps: readonly AdminPlaybookStep[];
  readonly edgeCases: readonly {
    readonly scenario: string;
    readonly resolution: string;
  }[];
  readonly dontTouch: readonly string[];
  readonly relatedModuleIds: readonly string[];
  readonly keywords: readonly string[];
  readonly version: number;
}

export interface AdminDailyRoutineItem {
  readonly label: string;
  readonly detail: string;
  readonly route: string;
}

export interface AdminDailyRoutineBlock {
  readonly id: string;
  readonly windowLabel: string;
  readonly title: string;
  readonly items: readonly AdminDailyRoutineItem[];
}

export interface AdminInteractiveStep {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly href?: string;
  readonly hrefLabel?: string;
  readonly gateBadge?: string;
}

export interface AdminRoleOnboarding {
  readonly id: string;
  readonly role: AdminRoleValue;
  readonly ring: AdminRing;
  readonly title: string;
  readonly summary: string;
  readonly mission: string;
  readonly privacyScope: string;
  readonly financialVisibility: string;
  readonly escalateWhen: readonly string[];
  readonly dontTouch: readonly string[];
  readonly routineBlocks: readonly AdminDailyRoutineBlock[];
  readonly priorityModuleIds: readonly string[];
  readonly recommendedPlaybookIds: readonly string[];
  readonly steps: readonly AdminInteractiveStep[];
  readonly version: number;
}

export type AdminQuickRuleCategory =
  "Legal y posventa" | "Seguridad y MFA" | "Catálogo y operación" | "Finanzas y DIAN";

export interface AdminQuickRule {
  readonly id: string;
  readonly category: AdminQuickRuleCategory;
  readonly label: string;
  readonly value: string;
  readonly detail: string;
  readonly route: string;
  readonly requiredPermission: AdminPermission | null;
}

export interface AdminShortcutEntry {
  readonly keys: readonly string[];
  readonly label: string;
  readonly description: string;
}

export interface AdminGlossaryEntry {
  readonly term: string;
  readonly definition: string;
  readonly sources: readonly {
    readonly guideId: string;
    readonly guideTitle: string;
    readonly route: string;
  }[];
}

export interface AdminRoleDetailRow {
  readonly role: AdminRoleValue;
  readonly ring: AdminRing;
  readonly primaryScope: string;
  readonly piiAccess: string;
  readonly financialVisibility: string;
  readonly escalatesTo: string;
  readonly moduleCount: number;
  readonly permissionCount: number;
  readonly canUseStepUpMfa: true;
}

// Legacy P6 contracts preserved 100% for backwards compatibility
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
