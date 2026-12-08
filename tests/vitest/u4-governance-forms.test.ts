import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { AdminRoleValue } from "../../packages/core/dist/index.js";

const confirmDialogSpy = vi.fn<(props: Record<string, unknown>) => null>(() => null);

vi.mock(
  "@/components/admin/admin-character-count",
  async () => import("../../apps/web/components/admin/admin-character-count"),
);
vi.mock("@/components/admin/ui", () => ({
  AdminConfirmDialog: (props: Record<string, unknown>) => confirmDialogSpy(props),
  AdminEmptyState: () => null,
  AdminStatusBadge: () => null,
}));
vi.mock(
  "@/components/admin/integration-credential-validation",
  async () => import("../../apps/web/components/admin/integration-credential-validation"),
);
vi.mock(
  "@/components/admin/integration-provider-guide",
  async () => import("../../apps/web/components/admin/integration-provider-guide"),
);
vi.mock(
  "@/components/admin/integration-provider-guides",
  async () => import("../../apps/web/components/admin/integration-provider-guides"),
);
vi.mock("@/components/auth/form-message", () => ({ FormMessage: () => null }));
vi.mock("@/components/auth/turnstile-field", () => ({ TurnstileField: () => null }));
vi.mock("@/components/forms", async () => import("../../apps/web/components/forms/index"));
vi.mock(
  "@/components/forms/dane-utils",
  async () => import("../../apps/web/components/forms/dane-utils"),
);
vi.mock(
  "@/components/forms/field-shell",
  async () => import("../../apps/web/components/forms/field-shell"),
);
vi.mock(
  "@/components/forms/input-guards",
  async () => import("../../apps/web/components/forms/input-guards"),
);
vi.mock(
  "@/components/forms/use-native-validity",
  async () => import("../../apps/web/components/forms/use-native-validity"),
);
vi.mock("@/lib/action-state", async () => import("../../apps/web/lib/action-state"));
vi.mock("@/lib/use-hydrated", () => ({ useHydrated: () => true }));
vi.mock("@/lib/actions/admin-invitation", () => ({ acceptAdminInvitationAction: vi.fn() }));
vi.mock("@/lib/actions/admin-integrations", () => ({
  createWompiCredentialAction: vi.fn(),
  reencryptCredentialAction: vi.fn(),
  revokeCredentialAction: vi.fn(),
  rotateWompiCredentialAction: vi.fn(),
  testIntegrationCredentialAction: vi.fn(),
}));
vi.mock("@/lib/actions/admin-meta-capi", () => ({
  reconcileMetaCapiAction: vi.fn(),
}));
vi.mock("@/lib/actions/admin-operational-credentials", () => ({
  createOperationalCredentialAction: vi.fn(),
  rotateOperationalCredentialAction: vi.fn(),
}));
vi.mock("@/lib/actions/admin-users", () => ({
  inviteAdministratorAction: vi.fn(),
  updateAdministratorAction: vi.fn(),
}));

import {
  AdminInvitationForm,
  validateAdminInvitationConfirmation,
  validateAdminInvitationPassword,
} from "../../apps/web/components/admin/admin-invitation-form";
import {
  AdministratorEditor,
  InviteAdministratorForm,
} from "../../apps/web/components/admin/admin-user-forms";
import {
  AuditFilterForm,
  SecurityEventFilterForm,
  UserFilterForm,
} from "../../apps/web/components/admin/governance-filter-forms";
import {
  CredentialRotationForm,
  WompiCredentialWizard,
} from "../../apps/web/components/admin/integration-credential-forms";
import { MetaCapiDashboard } from "../../apps/web/components/admin/meta-capi-dashboard";
import { OperationalCredentialForm } from "../../apps/web/components/admin/operational-credential-form";

const roleLabels: Record<AdminRoleValue, string> = {
  SUPERADMIN: "Superadministrador",
  OPERATIONS_MANAGER: "Dirección de operaciones",
  STORE_MANAGER: "Gestión de tienda",
  INVENTORY_BUYER: "Inventario y compras",
  FULFILLMENT: "Alistamiento y despacho",
  CUSTOMER_SUPPORT: "Servicio al cliente",
  FINANCE_ANALYST: "Análisis financiero",
  CMS_EDITOR: "Edición de contenido",
};

const daneOptions = [
  {
    code: "11001",
    name: "Bogotá, D.C.",
    departmentCode: "11",
    departmentName: "Bogotá, D.C.",
  },
  {
    code: "05001",
    name: "Medellín",
    departmentCode: "05",
    departmentName: "Antioquia",
  },
] as const;

function fieldNames(html: string): string[] {
  return Array.from(html.matchAll(/\bname="([^"]+)"/g), (match) => match[1]!);
}

function expectUniqueNames(html: string, allowed: readonly string[]): void {
  const names = fieldNames(html);
  expect(new Set(names).size).toBe(names.length);
  expect(names.sort()).toEqual([...allowed].sort());
}

describe("U4 — invitaciones administrativas inteligentes", () => {
  it("usa correo validado, conserva el FormData de invitación y muestra contador", () => {
    const html = renderToStaticMarkup(
      createElement(InviteAdministratorForm, { actorRole: "SUPERADMIN", labels: roleLabels }),
    );

    expect(html).toContain("Correo del administrador");
    expect(html).toContain('type="email"');
    expect(html).toContain("Elimina espacios y normaliza mayúsculas");
    expect(html).toContain("0/120");
    expect(html).toContain('noValidate=""');
    expect(html).toContain("Gestión de tienda (Anillo 2)");
    expect(html).toContain("Anillo 1: gobierno");
    expectUniqueNames(html, ["email", "displayName", "role"]);
  });

  it("exige confirmación en diálogo destructivo al suspender y muestra anillos en AdministratorEditor", () => {
    confirmDialogSpy.mockClear();
    const html = renderToStaticMarkup(
      createElement(AdministratorEditor, {
        target: { id: randomUUID(), role: "STORE_MANAGER", status: "ACTIVE" },
        actorRole: "SUPERADMIN",
        labels: roleLabels,
      }),
    );

    expect(html).toContain("Gestión de tienda (Anillo 2)");
    expect(html).toContain("Anillo 1: gobierno");
    expect(confirmDialogSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        open: false,
        title: "Suspender cuenta administrativa",
        confirmLabel: "Suspender administrador",
        tone: "destructive",
        description: expect.stringContaining("revocan todas sus sesiones activas"),
      }),
    );
    const source = readFileSync(
      fileURLToPath(
        new URL("../../apps/web/components/admin/admin-user-forms.tsx", import.meta.url),
      ),
      "utf8",
    );
    expect(source).toContain('selectedStatus === "SUSPENDED" && target.status !== "SUSPENDED"');
    expect(source).toContain("setConfirmSuspendOpen(true)");
  });

  it("valida confirmación vacía y política ASCII de contraseña en AdminInvitationForm", () => {
    expect(validateAdminInvitationConfirmation("Segura123456!", "", false)).toBeUndefined();
    expect(validateAdminInvitationConfirmation("Segura123456!", "", true)).toBe(
      "Confirma tu contraseña.",
    );
    expect(validateAdminInvitationConfirmation("Segura123456!", "OtraClave123!", false)).toBe(
      "Las contraseñas no coinciden.",
    );
    expect(
      validateAdminInvitationConfirmation("Segura123456!", "Segura123456!", true),
    ).toBeUndefined();

    expect(validateAdminInvitationPassword("")).toBeUndefined();
    expect(validateAdminInvitationPassword("Áá1234567890!")).toContain("minúscula");
    expect(validateAdminInvitationPassword("Áá1234567890!")).toContain("mayúscula");
    expect(validateAdminInvitationPassword("Segura123456!")).toBeUndefined();
  });

  it("renderiza OTP, criterios vivos y ambos campos de contraseña sin duplicar nombres", () => {
    const html = renderToStaticMarkup(
      createElement(AdminInvitationForm, {
        siteKey: "test-site-key",
        nonce: "test-nonce",
        defaultEmail: " Admin@Example.COM ",
      }),
    );

    expect(html).toContain('value="admin@example.com"');
    expect(html).toContain('aria-label="Dígito 1 de 6"');
    expect(html).toContain('aria-label="Dígito 6 de 6"');
    expect(html).toContain('id="password-criteria"');
    expect(html).toContain("Al menos 12 caracteres");
    expect(html).toContain("Una letra mayúscula");
    expect(html).toContain("Una letra minúscula");
    expect(html).toContain("Un número");
    expect(html).toContain("Un símbolo");
    expect(html).toContain("Mostrar contraseña");
    expectUniqueNames(html, ["email", "code", "password", "confirmation"]);
  });
});

describe("U4 — guías y contratos de la bóveda", () => {
  it("mantiene el asistente Wompi cerrado y muestra su guía sin secretos precargados", () => {
    const html = renderToStaticMarkup(
      createElement(WompiCredentialWizard, { environment: "LOCAL" }),
    );

    expect(html).toContain("Guía de conexión: Wompi");
    expect(html).toContain("Qué necesitas");
    expect(html).toContain("Dónde obtenerla");
    expect(html).toContain("Ambiente actual: LOCAL");
    expect(html).toContain("Impacto operativo");
    expect(html).toContain("0/120");
    expect(html).toContain('id="wompi-confirm"');
    expectUniqueNames(html, [
      "accountName",
      "publicKey",
      "privateKey",
      "integritySecret",
      "eventsSecret",
    ]);
    expect(html).not.toContain("prv_test_abcdefghijklmnopqrstuvwxyz");
  });

  it("usa encabezado h4 en guías dentro de tarjetas de rotación Wompi y valida Meta CAPI inline", () => {
    const rotationHtml = renderToStaticMarkup(
      createElement(CredentialRotationForm, {
        credential: {
          id: randomUUID(),
          provider: "wompi",
          environment: "LOCAL",
          keyVersion: 1,
          createdAt: "2026-11-24T12:00:00.000Z",
          updatedAt: "2026-11-24T12:00:00.000Z",
          revokedAt: null,
        },
      }),
    );
    expect(rotationHtml).toContain("<h4");
    expect(rotationHtml).toContain("<h5");
    expect(rotationHtml).not.toContain("<h3");

    const capiHtml = renderToStaticMarkup(
      createElement(MetaCapiDashboard, {
        canWrite: true,
        events: [
          {
            id: randomUUID(),
            eventId: "purchase:ord-1",
            eventName: "PURCHASE",
            orderId: randomUUID(),
            orderNumber: "MNT-2026-0001",
            status: "UNCERTAIN",
            eventTime: "2026-11-24T12:00:00.000Z",
            valueCents: "1500000",
            currency: "COP",
            attempts: 1,
            availableAt: "2026-11-24T12:00:00.000Z",
            version: 0,
            failureCode: "PROVIDER_UNCERTAIN",
            sentAt: null,
            completedAt: null,
            providerTraceId: null,
            reconciliationReference: null,
            reconcilable: true,
            retryable: true,
          },
        ],
      }),
    );
    expect(capiHtml).toContain('noValidate=""');
    expect(capiHtml).toContain('name="reference"');
  });

  it.each(["aveonline", "resend", "dian", "gemini", "meta"] as const)(
    "presenta la guía específica de %s sin añadir campos al contrato",
    (provider) => {
      const html = renderToStaticMarkup(
        createElement(OperationalCredentialForm, {
          environment: "LOCAL",
          credential: { id: randomUUID(), provider },
          daneOptions,
        }),
      );
      expect(html).toContain("Guía de conexión:");
      expect(html).toContain("Guardar o rotar");
      expect(html).toContain('rel="noopener noreferrer"');
      expect(html).not.toContain("TODO");
    },
  );

  it("serializa DANE y teléfono DIAN en los nombres existentes exactamente una vez", () => {
    const html = renderToStaticMarkup(
      createElement(OperationalCredentialForm, {
        environment: "LOCAL",
        credential: { id: randomUUID(), provider: "dian" },
        daneOptions,
      }),
    );

    expect(html).toContain("Municipio y departamento DANE del emisor");
    expect(html).toContain('role="combobox"');
    expect(html).toContain("+57");
    expect(html).toContain("Inicio del rango autorizado");
    expect(html).toContain("Fin del rango autorizado");
    expect(html).not.toContain('type="number"');
    expectUniqueNames(html, [
      "credentialId",
      "provider",
      "bearerToken",
      "providerUrl",
      "issuerNit",
      "issuerDv",
      "issuerLegalName",
      "issuerEmail",
      "issuerPhoneE164",
      "issuerAddress",
      "issuerDepartmentCode",
      "issuerDepartmentName",
      "issuerMunicipalityCode",
      "issuerMunicipalityName",
      "issuerPostalCode",
      "softwareId",
      "softwarePin",
      "signatureTrustAnchorPem",
      "invoicePrefix",
      "invoiceResolutionNumber",
      "invoiceResolutionStart",
      "invoiceResolutionEnd",
      "invoiceResolutionDate",
      "invoiceResolutionValidFrom",
      "invoiceResolutionValidTo",
      "creditNotePrefix",
    ]);
  });

  it("conserva los campos de creación Aveonline y el selector cerrado de proveedores", () => {
    const html = renderToStaticMarkup(
      createElement(OperationalCredentialForm, { environment: "LOCAL", daneOptions }),
    );

    expect(html).toContain('id="operational-provider"');
    expect(html).toMatch(/<option value="aveonline"[^>]*>Aveonline<\/option>/);
    expect(html).toContain('<option value="resend">Resend</option>');
    expectUniqueNames(html, [
      "provider",
      "accountName",
      "username",
      "password",
      "companyId",
      "companyCode",
      "companyDocument",
      "originLegalName",
      "originEmail",
      "agentId",
      "carrierId",
      "authUrl",
      "labelsUrl",
      "lookupUrl",
    ]);
  });
});

describe("U4 — filtros accesibles de Gobierno", () => {
  it("expone errores inline de auditoría y conserva los valores inválidos para corregirlos", () => {
    const html = renderToStaticMarkup(
      createElement(AuditFilterForm, {
        canReadUsers: true,
        initialValues: {
          actor: "Admin",
          action: "BAD-ACTION",
          targetType: "Admin User",
          selfDealing: "invalid",
          from: "2026-02-02",
          to: "2026-01-01",
        },
      }),
    );

    expect(html).toContain('value="BAD-ACTION"');
    expect(html).toContain('id="audit-action-error" role="alert"');
    expect(html).toContain('id="audit-target-type-error" role="alert"');
    expect(html).toContain('id="audit-self-dealing-error" role="alert"');
    expect(html).toContain('id="audit-to-error" role="alert"');
    expect(html).toContain('list="audit-action-suggestions"');
    expect(html).toContain('id="audit-action-suggestions"');
    expect(html).toContain('list="audit-target-type-suggestions"');
    expect(html).toContain('id="audit-target-type-suggestions"');
    expect(html).toContain('href="/admin/auditoria"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('noValidate=""');
  });

  it("usa selectores cerrados y valida búsqueda, rol y estado de usuarios", () => {
    const html = renderToStaticMarkup(
      createElement(UserFilterForm, {
        initialValues: { q: "x".repeat(101), role: "ROOT", status: "DELETED" },
        roles: [
          { value: "SUPERADMIN", label: "Superadministrador" },
          { value: "CMS_EDITOR", label: "Edición de contenido" },
        ],
      }),
    );

    expect(html).toContain('id="user-search-error" role="alert"');
    expect(html).toContain('id="user-role-error" role="alert"');
    expect(html).toContain('id="user-status-error" role="alert"');
    expect(html).toContain('href="/admin/usuarios"');
    expect(html).toContain("Todos los roles");
    expect(html).toContain("Todos los estados");
  });

  it("filtra seguridad por tipos conocidos y preserva la pestaña de actividad al limpiar", () => {
    const html = renderToStaticMarkup(
      createElement(SecurityEventFilterForm, {
        initialValues: { eventType: "UNKNOWN", from: "2026-02-01", to: "2026-01-01" },
        eventTypes: [{ value: "ADMIN_LOGIN_SUCCEEDED", label: "Inicio exitoso" }],
      }),
    );

    expect(html).toContain('id="security-event-type-error" role="alert"');
    expect(html).toContain('id="security-to-error" role="alert"');
    expect(html).toContain('name="tab" value="actividad"');
    expect(html).toContain('href="/admin/seguridad?tab=actividad"');
    expect(html).toContain("Todos los eventos");
  });
});
