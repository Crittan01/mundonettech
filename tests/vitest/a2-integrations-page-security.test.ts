import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createContext, Script } from "node:vm";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

import * as adminPresenters from "../../apps/web/lib/admin-presenters.js";
import * as adminSearchParams from "../../apps/web/lib/admin-search-params.js";
import * as core from "../../packages/core/dist/index.js";
import * as integrations from "../../packages/integrations/dist/index.js";

const webRequire = createRequire(new URL("../../apps/web/package.json", import.meta.url));
const actorAdminUserId = "123e4567-e89b-42d3-a456-426614174000";
const accountName = "persona-privada@example.test";

class AdminAuthorizationError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "AdminAuthorizationError";
  }
}

interface PageModule {
  default(input?: { searchParams?: Promise<{ cursor?: string | string[] }> }): Promise<unknown>;
}

function loadPage(mocks: Record<string, unknown>): PageModule {
  const filename = fileURLToPath(
    new URL("../../apps/web/app/admin/(protected)/integraciones/page.tsx", import.meta.url),
  );
  const output = ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: {
      esModuleInterop: true,
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: filename,
  }).outputText;
  const pageModule = { exports: {} as Record<string, unknown> };
  const localRequire = (id: string): unknown => {
    if (Object.hasOwn(mocks, id)) return mocks[id];
    if (id === "@mundonettech/integrations") return integrations;
    if (id === "@/lib/admin-presenters") return adminPresenters;
    if (id === "@/lib/admin-search-params") return adminSearchParams;
    return webRequire(id) as unknown;
  };
  const context = createContext({
    ArrayBuffer,
    BigInt,
    Buffer,
    Date,
    Error,
    FormData,
    Headers,
    Intl,
    JSON,
    Map,
    Number,
    Object,
    Promise,
    RangeError,
    RegExp,
    Set,
    TextDecoder,
    TextEncoder,
    TypeError,
    URL,
    URLSearchParams,
    Uint8Array,
    console,
    exports: pageModule.exports,
    module: pageModule,
    process,
    require: localRequire,
  });
  new Script(output, { filename }).runInContext(context);
  return pageModule.exports as unknown as PageModule;
}

function session(role: "FINANCE_ANALYST" | "SUPERADMIN" = "FINANCE_ANALYST") {
  return {
    profile: { id: actorAdminUserId, role },
    lastMfaAt: new Date(),
    supabase: { auth: { mfa: { listFactors: vi.fn() } } },
  };
}

interface ElementLike {
  type?: unknown;
  key?: string | null;
  props?: Record<string, unknown>;
}

function asElement(node: unknown): ElementLike {
  if (!node || typeof node !== "object") {
    throw new Error("Expected a React element.");
  }
  return node as ElementLike;
}

function directChildren(node: unknown): unknown[] {
  const children = asElement(node).props?.children;
  return Array.isArray(children) ? children : children !== undefined ? [children] : [];
}

function findElementsByType(
  node: unknown,
  targetType: unknown,
  seen = new WeakSet<object>(),
): ElementLike[] {
  if (!node || typeof node !== "object") return [];
  if (seen.has(node)) return [];
  seen.add(node);
  if (Array.isArray(node)) {
    return node.flatMap((entry) => findElementsByType(entry, targetType, seen));
  }
  const element = node as ElementLike;
  const matches: ElementLike[] = element.type === targetType ? [element] : [];
  const entries =
    element.props && typeof element.props === "object"
      ? Object.values(element.props)
      : Object.values(node as Record<string, unknown>);
  for (const value of entries) {
    matches.push(...findElementsByType(value, targetType, seen));
  }
  return matches;
}

function componentMocks() {
  const component = (name: string) => {
    const mock = () => null;
    Object.defineProperty(mock, "name", { value: name });
    return mock;
  };
  const daneFindMany = vi.fn(async () => []);
  const mocks = {
    "@/components/admin/cms-step-up": { CmsStepUp: component("CmsStepUp") },
    "@/components/admin/ui": {
      AdminCard: component("AdminCard"),
      AdminEmptyState: component("AdminEmptyState"),
      AdminFilterBar: component("AdminFilterBar"),
      AdminKpiCard: component("AdminKpiCard"),
      AdminPageHeader: component("AdminPageHeader"),
      AdminStatusBadge: component("AdminStatusBadge"),
      AdminTabs: component("AdminTabs"),
    },
    "@/components/admin/integration-provider-guide": {
      IntegrationProviderGuide: component("IntegrationProviderGuide"),
    },
    "@/components/admin/meta-capi-dashboard": { MetaCapiDashboard: component("MetaCapiDashboard") },
    "@/components/admin/meta-catalog-refresh-button": {
      MetaCatalogRefreshButton: component("MetaCatalogRefreshButton"),
    },
    "@/components/admin/operational-credential-form": {
      OperationalCredentialForm: component("OperationalCredentialForm"),
    },
    "@/components/admin/integration-credential-forms": {
      CredentialRotationForm: component("CredentialRotationForm"),
      MfaStepUpTriggerButton: component("MfaStepUpTriggerButton"),
      ReencryptCredentialForm: component("ReencryptCredentialForm"),
      RevokeCredentialForm: component("RevokeCredentialForm"),
      TestCredentialConnectionForm: component("TestCredentialConnectionForm"),
      WompiCredentialWizard: component("WompiCredentialWizard"),
    },
    "@/components/ui/button": { Button: component("Button") },
    "@/components/ui/select": { Select: component("Select") },
    "@/lib/db": {
      getDatabase: () => ({ daneDepartment: { findMany: daneFindMany } }),
    },
    "next/link": { __esModule: true, default: component("Link") },
    "next/navigation": { redirect: vi.fn() },
  };
  return { mocks, daneFindMany };
}

describe("A2 — integrations page recent MFA and safe RSC", () => {
  it("protects vault/CAPI/feed reads on MFA_STALE for read-only actors without unmounting shell", async () => {
    const getIntegrationCredentialVault = vi.fn();
    const metaCapiService = vi.fn();
    const getMetaCatalogFeed = vi.fn();
    const getIntegrationEnvironment = vi.fn(() => "LOCAL");
    const getAdminSession = vi.fn().mockRejectedValue(new AdminAuthorizationError("MFA_STALE"));
    const { mocks, daneFindMany } = componentMocks();
    const page = loadPage({
      "@mundonettech/core": core,
      ...mocks,
      "@/lib/security/admin-auth": {
        AdminAuthorizationError,
        getAdminSession,
        requireAdminPage: vi.fn(async () => session("FINANCE_ANALYST")),
      },
      "@/lib/integrations": {
        getIntegrationCredentialVault,
        getIntegrationEnvironment,
        metaCapiService,
      },
      "@/lib/seo-data": { getMetaCatalogFeed },
    });
    const tree = await page.default();
    const serialized = JSON.stringify(tree);
    expect(serialized).toContain("Confirma tu autenticador");
    expect(serialized).toContain("#admin-step-up-prompt");
    expect(serialized).toContain("Vista de solo lectura");
    expect(
      findElementsByType(tree, mocks["@/components/admin/cms-step-up"].CmsStepUp),
    ).toHaveLength(1);
    expect(findElementsByType(tree, mocks["@/components/admin/ui"].AdminTabs)).toHaveLength(1);
    expect(
      findElementsByType(
        tree,
        mocks["@/components/admin/integration-credential-forms"].WompiCredentialWizard,
      ),
    ).toHaveLength(0);
    expect(
      findElementsByType(
        tree,
        mocks["@/components/admin/operational-credential-form"].OperationalCredentialForm,
      ),
    ).toHaveLength(0);
    expect(getAdminSession).toHaveBeenCalledWith({
      permission: "integrations:read",
      requireRecentMfa: true,
    });
    expect(getIntegrationCredentialVault).not.toHaveBeenCalled();
    expect(metaCapiService).not.toHaveBeenCalled();
    expect(getMetaCatalogFeed).not.toHaveBeenCalled();
    expect(daneFindMany).not.toHaveBeenCalled();
  });

  it("keeps AdminTabs, WompiCredentialWizard and OperationalCredentialForm mounted in identical tree slots across MFA_STALE and fresh MFA while blocking sensitive reads", async () => {
    const getIntegrationCredentialVault = vi.fn();
    const metaCapiService = vi.fn();
    const getMetaCatalogFeed = vi.fn();
    const { mocks: staleMocks } = componentMocks();
    const stalePage = loadPage({
      "@mundonettech/core": core,
      ...staleMocks,
      "@/lib/security/admin-auth": {
        AdminAuthorizationError,
        getAdminSession: vi.fn().mockRejectedValue(new AdminAuthorizationError("MFA_STALE")),
        requireAdminPage: vi.fn(async () => session("SUPERADMIN")),
      },
      "@/lib/integrations": {
        getIntegrationCredentialVault,
        getIntegrationEnvironment: vi.fn(() => "LOCAL"),
        metaCapiService,
      },
      "@/lib/seo-data": { getMetaCatalogFeed },
    });
    const staleTree = await stalePage.default();
    expect(getIntegrationCredentialVault).not.toHaveBeenCalled();
    expect(metaCapiService).not.toHaveBeenCalled();
    expect(getMetaCatalogFeed).not.toHaveBeenCalled();

    const staleSerialized = JSON.stringify(staleTree);
    expect(staleSerialized).toContain("Catálogo de Meta y eventos CAPI protegidos");
    expect(staleSerialized).toContain("Credenciales registradas protegidas");
    expect(staleSerialized).not.toContain("123e4567-e89b-42d3-a456-426614174001");
    expect(
      findElementsByType(
        staleTree,
        staleMocks["@/components/admin/integration-credential-forms"].WompiCredentialWizard,
      ),
    ).toHaveLength(1);
    expect(
      findElementsByType(
        staleTree,
        staleMocks["@/components/admin/operational-credential-form"].OperationalCredentialForm,
      ),
    ).toHaveLength(1);

    const { mocks: freshMocks } = componentMocks();
    const freshPage = loadPage({
      "@mundonettech/core": core,
      ...freshMocks,
      "@/lib/security/admin-auth": {
        AdminAuthorizationError,
        getAdminSession: vi.fn(async () => session("SUPERADMIN")),
        requireAdminPage: vi.fn(async () => session("SUPERADMIN")),
      },
      "@/lib/integrations": {
        getIntegrationCredentialVault: vi.fn(() => ({
          list: vi.fn(async () => ({ items: [], nextCursor: null })),
        })),
        getIntegrationEnvironment: vi.fn(() => "LOCAL"),
        metaCapiService: vi.fn(() => ({
          listEventsPage: vi.fn(async () => ({
            items: [],
            total: 0,
            page: 1,
            pageSize: 20,
            totalPages: 1,
          })),
        })),
      },
      "@/lib/seo-data": {
        getMetaCatalogFeed: vi.fn(async () => ({ accepted: 0, issues: [] })),
      },
    });
    const freshTree = await freshPage.default();

    const childNames = (tree: unknown) =>
      directChildren(tree).map((child) => {
        const element = asElement(child);
        return typeof element.type === "function" ? element.type.name : String(element.type);
      });
    expect(childNames(staleTree)).toEqual(["AdminPageHeader", "div", "CmsStepUp", "AdminTabs"]);
    expect(childNames(staleTree)).toEqual(childNames(freshTree));

    const staleTabs = asElement(directChildren(staleTree)[3]);
    const freshTabs = asElement(directChildren(freshTree)[3]);
    expect(staleTabs.key).toBe("conexiones");
    expect(staleTabs.key).toBe(freshTabs.key);

    const staleTabItems = staleTabs.props?.tabs as Array<{ id: string; content: unknown }>;
    const freshTabItems = freshTabs.props?.tabs as Array<{ id: string; content: unknown }>;
    expect(staleTabItems.map((tab) => tab.id)).toEqual(["conexiones", "meta", "credenciales"]);
    expect(freshTabItems.map((tab) => tab.id)).toEqual(["conexiones", "meta", "credenciales"]);
    expect(
      findElementsByType(
        staleTabItems[0]?.content,
        staleMocks["@/components/admin/integration-credential-forms"].WompiCredentialWizard,
      ),
    ).toHaveLength(1);
    expect(
      findElementsByType(
        staleTabItems[0]?.content,
        staleMocks["@/components/admin/operational-credential-form"].OperationalCredentialForm,
      ),
    ).toHaveLength(1);
    expect(staleSerialized).not.toContain("Estado de integraciones en LOCAL");
    expect(staleSerialized).toContain("Estado de integraciones protegido por MFA");
    expect(
      findElementsByType(
        staleTabItems[0]?.content,
        staleMocks["@/components/admin/integration-credential-forms"].MfaStepUpTriggerButton,
      ),
    ).toHaveLength(1);
    expect(
      findElementsByType(
        staleTabItems[0]?.content,
        staleMocks["@/components/admin/integration-credential-forms"].WompiCredentialWizard,
      )[0]?.props?.activeSummary,
    ).toBeUndefined();
    expect(
      findElementsByType(
        staleTabItems[0]?.content,
        staleMocks["@/components/admin/integration-credential-forms"].WompiCredentialWizard,
      )[0]?.props?.mfaStale,
    ).toBe(true);
    expect(
      findElementsByType(
        staleTabItems[0]?.content,
        staleMocks["@/components/admin/operational-credential-form"].OperationalCredentialForm,
      )[0]?.props?.activeProviders,
    ).toBeUndefined();
    expect(
      findElementsByType(
        staleTabItems[0]?.content,
        staleMocks["@/components/admin/operational-credential-form"].OperationalCredentialForm,
      )[0]?.props?.mfaStale,
    ).toBe(true);
  });

  it("surfaces active provider status, live probes and form summaries in Tab 1 without leaking accountName or revoked credentials", async () => {
    const activeAveonlineId = "123e4567-e89b-42d3-a456-426614174011";
    const activeWompiId = "123e4567-e89b-42d3-a456-426614174012";
    const revokedResendId = "123e4567-e89b-42d3-a456-426614174013";
    const otherEnvDianId = "123e4567-e89b-42d3-a456-426614174014";
    const list = vi.fn(async () => ({
      items: [
        {
          id: activeAveonlineId,
          provider: "aveonline",
          accountName,
          environment: "LOCAL",
          keyVersion: 2,
          createdAt: new Date("2026-12-08T14:00:00.000Z"),
          updatedAt: new Date("2026-12-08T15:00:00.000Z"),
          revokedAt: null,
        },
        {
          id: activeWompiId,
          provider: "wompi",
          accountName: "wompi-privado@example.test",
          environment: "LOCAL",
          keyVersion: 1,
          createdAt: new Date("2026-12-08T13:00:00.000Z"),
          updatedAt: new Date("2026-12-08T14:30:00.000Z"),
          revokedAt: null,
        },
        {
          id: revokedResendId,
          provider: "resend",
          accountName: "resend-revocado@example.test",
          environment: "LOCAL",
          keyVersion: 1,
          createdAt: new Date("2026-12-01T12:00:00.000Z"),
          updatedAt: new Date("2026-12-02T12:00:00.000Z"),
          revokedAt: new Date("2026-12-03T12:00:00.000Z"),
        },
        {
          id: otherEnvDianId,
          provider: "dian",
          accountName: "dian-prd@example.test",
          environment: "PRD",
          keyVersion: 1,
          createdAt: new Date("2026-12-01T12:00:00.000Z"),
          updatedAt: new Date("2026-12-01T12:00:00.000Z"),
          revokedAt: null,
        },
      ],
      nextCursor: null,
    }));
    const { mocks } = componentMocks();
    const page = loadPage({
      "@mundonettech/core": core,
      ...mocks,
      "@/lib/security/admin-auth": {
        AdminAuthorizationError,
        getAdminSession: vi.fn(async () => session("SUPERADMIN")),
        requireAdminPage: vi.fn(async () => session("SUPERADMIN")),
      },
      "@/lib/integrations": {
        getIntegrationCredentialVault: vi.fn(() => ({ list })),
        getIntegrationEnvironment: vi.fn(() => "LOCAL"),
        metaCapiService: vi.fn(() => ({
          listEventsPage: vi.fn(async () => ({
            items: [],
            total: 0,
            page: 1,
            pageSize: 20,
            totalPages: 1,
          })),
        })),
      },
      "@/lib/seo-data": {
        getMetaCatalogFeed: vi.fn(async () => ({ accepted: 0, issues: [] })),
      },
    });

    const tree = await page.default();
    const serialized = JSON.stringify(tree);
    expect(serialized).toContain("Estado de integraciones en LOCAL");
    expect(serialized).toContain("integration-status-aveonline");
    expect(serialized).toContain("integration-status-wompi");
    expect(serialized).not.toContain(accountName);
    expect(serialized).not.toContain("wompi-privado@example.test");
    expect(serialized).not.toContain("accountName");

    const tabs = asElement(directChildren(tree)[3]);
    const tabItems = tabs.props?.tabs as Array<{ id: string; content: unknown }>;
    const tab1Content = tabItems[0]?.content;
    const probeForms = findElementsByType(
      tab1Content,
      mocks["@/components/admin/integration-credential-forms"].TestCredentialConnectionForm,
    );
    expect(probeForms.map((entry) => entry.props?.credentialId)).toEqual([
      activeWompiId,
      activeAveonlineId,
    ]);

    const wompiWizard = findElementsByType(
      tab1Content,
      mocks["@/components/admin/integration-credential-forms"].WompiCredentialWizard,
    )[0];
    expect(wompiWizard?.props?.activeSummary).toEqual(
      expect.objectContaining({ id: activeWompiId, count: 1, keyVersion: 1 }),
    );

    const operationalForm = findElementsByType(
      tab1Content,
      mocks["@/components/admin/operational-credential-form"].OperationalCredentialForm,
    )[0];
    expect(operationalForm?.props?.activeProviders).toEqual({
      aveonline: expect.objectContaining({ id: activeAveonlineId, count: 1, keyVersion: 2 }),
    });
  });

  it("passes the active actor to both domain reads, mounts CmsStepUp for readers and never serializes accountName", async () => {
    const list = vi.fn(async () => ({
      items: [
        {
          id: "123e4567-e89b-42d3-a456-426614174001",
          provider: "meta",
          accountName,
          environment: "LOCAL",
          keyVersion: 1,
          createdAt: new Date("2026-11-24T12:00:00.000Z"),
          updatedAt: new Date("2026-11-24T12:00:00.000Z"),
          revokedAt: null,
        },
      ],
      nextCursor: null,
    }));
    const listEventsPage = vi.fn(async () => ({
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    }));
    const getIntegrationCredentialVault = vi.fn(() => ({ list }));
    const metaCapiService = vi.fn(() => ({ listEventsPage }));
    const { mocks } = componentMocks();
    const page = loadPage({
      "@mundonettech/core": core,
      ...mocks,
      "@/lib/security/admin-auth": {
        AdminAuthorizationError,
        getAdminSession: vi.fn(async () => session()),
        requireAdminPage: vi.fn(async () => session()),
      },
      "@/lib/integrations": {
        getIntegrationCredentialVault,
        getIntegrationEnvironment: vi.fn(() => "LOCAL"),
        metaCapiService,
      },
      "@/lib/seo-data": {
        getMetaCatalogFeed: vi.fn(async () => ({ accepted: 0, issues: [] })),
      },
    });
    const tree = await page.default();
    const serialized = JSON.stringify(tree);
    expect(list).toHaveBeenCalledWith(actorAdminUserId, { includeRevoked: true, limit: 100 });
    expect(listEventsPage).toHaveBeenCalledWith(actorAdminUserId, {
      page: 1,
      pageSize: 20,
    });
    expect(
      findElementsByType(tree, mocks["@/components/admin/cms-step-up"].CmsStepUp),
    ).toHaveLength(1);
    expect(serialized).not.toContain(accountName);
    expect(serialized).not.toContain("accountName");
    expect(serialized).toContain("123e4567-e89b-42d3-a456-426614174001");
  });

  it("passes the cursor to the domain and renders safe navigation beyond 100 credentials", async () => {
    const cursor = "123e4567-e89b-42d3-a456-426614174001";
    const nextCursor = "123e4567-e89b-42d3-a456-426614174002";
    const list = vi.fn(async () => ({
      items: [
        {
          id: "123e4567-e89b-42d3-a456-426614174003",
          provider: "meta",
          accountName,
          environment: "LOCAL",
          keyVersion: 1,
          createdAt: new Date("2026-11-24T12:00:00.000Z"),
          updatedAt: new Date("2026-11-24T12:00:00.000Z"),
          revokedAt: null,
        },
      ],
      nextCursor,
    }));
    const { mocks } = componentMocks();
    const page = loadPage({
      "@mundonettech/core": core,
      ...mocks,
      "@/lib/security/admin-auth": {
        AdminAuthorizationError,
        getAdminSession: vi.fn(async () => session()),
        requireAdminPage: vi.fn(async () => session()),
      },
      "@/lib/integrations": {
        getIntegrationCredentialVault: vi.fn(() => ({ list })),
        getIntegrationEnvironment: vi.fn(() => "LOCAL"),
        metaCapiService: vi.fn(() => ({
          listEventsPage: vi.fn(async () => ({
            items: [],
            total: 0,
            page: 1,
            pageSize: 20,
            totalPages: 1,
          })),
        })),
      },
      "@/lib/seo-data": {
        getMetaCatalogFeed: vi.fn(async () => ({ accepted: 0, issues: [] })),
      },
    });

    const tree = await page.default({ searchParams: Promise.resolve({ cursor }) });
    const serialized = JSON.stringify(tree);
    expect(list).toHaveBeenCalledWith(actorAdminUserId, {
      includeRevoked: true,
      limit: 100,
      cursor,
    });
    expect(serialized).toContain("Primera página");
    expect(serialized).toContain("Siguiente página");
    expect(serialized).toContain(`/admin/integraciones?tab=credenciales&cursor=${nextCursor}`);
    expect(serialized).not.toContain(accountName);
    expect(serialized).not.toContain("accountName");
  });
});

describe("A2 — channel request stability across RSC refreshes", () => {
  it("pins ledger version and idempotency key to the original client request", () => {
    const filename = fileURLToPath(
      new URL("../../apps/web/components/admin/channel-order-actions.tsx", import.meta.url),
    );
    const source = readFileSync(filename, "utf8");
    expect(source).toContain("const [adjustmentRequest] = useState(() => ({");
    expect(source).toContain("expectedVersion: order.version");
    expect(source).toContain("idempotencyKey: adjustmentIdempotencyKey");
    expect(source).toContain("value={adjustmentRequest.expectedVersion}");
    expect(source).toContain('name="idempotencyKey"');
    expect(source).toContain("value={adjustmentRequest.idempotencyKey}");
  });

  it("pins offer optimistic version to the original client request and advances only on own success", () => {
    const filename = fileURLToPath(
      new URL("../../apps/web/components/admin/channel-catalog-forms.tsx", import.meta.url),
    );
    const source = readFileSync(filename, "utf8");
    expect(source).toContain("const [initialVersion] = useState(offer.version);");
    expect(source).toContain('state.status === "success" && state.values?.version');
    expect(source).toContain('name="version" value={expectedVersion}');
  });
});

describe("A5 — DIAN trust anchor wizard", () => {
  it("exposes the X.509 trust anchor as a multiline field required only in PRD", () => {
    const filename = fileURLToPath(
      new URL("../../apps/web/components/admin/operational-credential-form.tsx", import.meta.url),
    );
    const source = readFileSync(filename, "utf8");
    expect(source).toContain('name: "signatureTrustAnchorPem"');
    expect(source).toContain("Certificado X.509 del firmante");
    expect(source).toContain("multiline: true");
    expect(source).toContain('field.name === "signatureTrustAnchorPem"');
    expect(source).toContain('environment === "PRD"');
    expect(source).toMatch(/<Textarea|<textarea/);
  });
});

describe("A8 — credential form progress and repeated success", () => {
  it("re-arms the Wompi success view for every new submission and exposes pending states", () => {
    const source = readFileSync(
      fileURLToPath(
        new URL(
          "../../apps/web/components/admin/integration-credential-forms.tsx",
          import.meta.url,
        ),
      ),
      "utf8",
    );
    expect(source).toContain("dismissedState !== state");
    expect(source).toContain("advanceOrEncrypt();");
    expect(source).toContain('pending ? "Probando conexión…"');
    expect(source).toContain('pending ? "Recifrando…"');
    expect(source).toContain('pending ? "Revocando…"');
    expect(source.match(/aria-busy=\{pending\}/g)).toHaveLength(5);
  });

  it("never combines a React 19 function action prop with an explicit method attribute", () => {
    const files = [
      "../../apps/web/components/admin/admin-shell.tsx",
      "../../apps/web/app/admin/login/mfa/page.tsx",
      "../../apps/web/components/admin/notification-read-form.tsx",
      "../../apps/web/components/account/account-forms.tsx",
    ];
    for (const relativePath of files) {
      const source = readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), "utf8");
      const formTags = Array.from(source.matchAll(/<form\b[\s\S]*?>/g), (match) => match[0]);
      for (const tag of formTags) {
        expect(/action=\{/.test(tag) && /\bmethod=/.test(tag), `${relativePath}: ${tag}`).toBe(
          false,
        );
      }
    }
  });
});
