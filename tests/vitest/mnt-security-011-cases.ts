import { randomBytes, randomUUID } from "node:crypto";

import type { Client as PgClient } from "pg";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import * as core from "../../packages/core/dist/index.js";
import * as dbPackage from "../../packages/db/dist/index.js";
import * as integrations from "../../packages/integrations/dist/index.js";
import * as actionState from "../../apps/web/lib/action-state";
import { loadActionModule } from "./a2-action-loader";

type Action = (
  previous: actionState.ActionState,
  formData: FormData,
) => Promise<actionState.ActionState>;

const mocks = {
  getAdminSession: vi.fn(),
  consumeOperationRateLimit: vi.fn(async () => undefined),
  revalidatePath: vi.fn(),
  updateTag: vi.fn(),
  listAgents: vi.fn(),
};

let sql: PgClient;
let database: dbPackage.PrismaClient;
let actions: Record<string, Action>;
let actorId: string;
let locationId: string;
let actorMutation: (() => Promise<void>) | null = null;
let mutationObserved = false;
let baselineAuditCount = 0;

function bytes(): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(randomBytes(32));
}

function instrumentActorTransaction(db: dbPackage.PrismaClient): dbPackage.PrismaClient {
  const wrapTransaction = (tx: dbPackage.Prisma.TransactionClient) =>
    new Proxy(tx, {
      get(target, property) {
        const value = Reflect.get(target, property);
        if (property === "$queryRaw") {
          return async (...args: unknown[]) => {
            const query = args[0];
            const text = Array.isArray(query) ? query.join("?") : String(query);
            if (text.includes('FROM "AdminUser"') && actorMutation) {
              const mutate = actorMutation;
              actorMutation = null;
              mutationObserved = true;
              await mutate();
            }
            return await Reflect.apply(value as (...input: unknown[]) => unknown, target, args);
          };
        }
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  return new Proxy(db, {
    get(target, property) {
      const value = Reflect.get(target, property);
      if (property === "$transaction") {
        return async (callback: (tx: dbPackage.Prisma.TransactionClient) => Promise<unknown>) =>
          await Reflect.apply(value as (...input: unknown[]) => unknown, target, [
            async (tx: dbPackage.Prisma.TransactionClient) => await callback(wrapTransaction(tx)),
          ]);
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

const aveonlinePlaintext = new TextEncoder().encode(
  JSON.stringify({
    username: "integration-user",
    password: "integration-password",
    companyId: "6077",
    companyCode: "company-code",
    companyDocument: "9010000001",
    originLegalName: "Integración logística",
    originEmail: "logistica@example.test",
    agentId: "2600",
    carrierId: "29",
    authUrl: "http://127.0.0.1:54427/auth",
    labelsUrl: "http://127.0.0.1:54427/labels",
    lookupUrl: "http://127.0.0.1:54427/labels?ref={requestKey}",
  }),
);

export function registerMntSecurity011Cases(context: {
  readonly database: () => dbPackage.PrismaClient;
  readonly sql: () => PgClient;
}): void {
  beforeAll(async () => {
    database = context.database();
    sql = context.sql();
    const actor = await database.adminUser.create({
      data: {
        authUserId: randomUUID(),
        email: `mnt-sec-011-${randomUUID()}@example.test`,
        displayName: "Actor logístico TOCTOU",
        role: "SUPERADMIN",
        status: "ACTIVE",
      },
    });
    actorId = actor.id;
    await database.daneDepartment.upsert({
      where: { code: "11" },
      create: { code: "11", name: "Bogotá" },
      update: {},
    });
    await database.daneMunicipality.upsert({
      where: { code: "11001" },
      create: {
        code: "11001",
        departmentCode: "11",
        name: "Bogotá, D.C.",
        locationType: "Municipio",
      },
      update: {},
    });
    const location = await database.stockLocation.create({
      data: {
        code: "MNTSEC011",
        name: "Bodega TOCTOU",
        type: "LOCAL_MAIN",
        addressLine1: "Dirección original 123",
        phoneE164: "+573000000001",
      },
    });
    locationId = location.id;
    await database.storeSettings.upsert({
      where: { key: "default" },
      create: {
        key: "default",
        taxRegime: "NO_RESPONSABLE_IVA",
        annualRevenueAlertUvt: 3500,
        currency: "COP",
        timeZone: "America/Bogota",
        orderNumberPrefix: "MNT",
        orderNumberPadding: 4,
        shippingConfig: {},
      },
      update: { shippingConfig: {} },
    });

    mocks.getAdminSession.mockImplementation(async () => ({
      profile: { id: actorId, role: "SUPERADMIN" },
    }));
    mocks.listAgents.mockResolvedValue({
      resolvedAgent: {
        id: "2600",
        name: "Agente TOCTOU",
        addressLine1: "Dirección sincronizada 456",
        phoneE164: "+573000000002",
        cityRaw: "BOGOTA(BOGOTA)",
        isPrincipal: true,
      },
    });
    const common = {
      "@mundonettech/config/store": {
        storeConfig: {
          name: "MundoNetTech",
          currency: "COP",
          timeZone: "America/Bogota",
          tax: { regime: "NO_RESPONSABLE_IVA" },
          orderNumber: { prefix: "MNT" },
        },
      },
      "@mundonettech/core": core,
      "@mundonettech/db": {
        ...dbPackage,
        consumeOperationRateLimit: mocks.consumeOperationRateLimit,
      },
      "@mundonettech/integrations": {
        ...integrations,
        AveonlineShippingProvider: class {
          listAgents() {
            return mocks.listAgents();
          }
        },
      },
      "next/cache": { revalidatePath: mocks.revalidatePath, updateTag: mocks.updateTag },
      "@/lib/action-state": actionState,
      "@/lib/db": { getDatabase: () => instrumentActorTransaction(database) },
      "@/lib/integrations": {
        getIntegrationEnvironment: () => dbPackage.IntegrationEnvironment.LOCAL,
        getIntegrationCredentialVault: () => ({
          forSystemProvider: () => ({
            list: async () => ({
              items: [{ id: randomUUID(), provider: "aveonline", revokedAt: null }],
            }),
            reveal: async () => Uint8Array.from(aveonlinePlaintext),
          }),
        }),
        shippingService: vi.fn(),
      },
      "@/lib/security/admin-auth": {
        AdminAuthorizationError: dbPackage.AdminActorAuthorizationError,
        getAdminSession: mocks.getAdminSession,
      },
      "@/lib/security/request-context": {
        getRequestSecurityContext: async () => ({ ipHash: bytes(), userAgentHash: bytes() }),
      },
    };
    actions = loadActionModule<Record<string, Action>>("admin-logistics", common);
  }, 240_000);

  beforeEach(async () => {
    actorMutation = null;
    mutationObserved = false;
    vi.clearAllMocks();
    await database.adminUser.updateMany({
      where: { id: actorId },
      data: { role: "SUPERADMIN", status: "ACTIVE", deletedAt: null },
    });
    await database.stockLocation.update({
      where: { id: locationId },
      data: {
        addressLine1: "Dirección original 123",
        phoneE164: "+573000000001",
        departmentCode: null,
        municipalityCode: null,
      },
    });
    await database.storeSettings.update({
      where: { key: "default" },
      data: { shippingConfig: {}, updatedByAdminUserId: null },
    });
    baselineAuditCount = await database.adminActionLog.count({
      where: { actorAdminUserId: actorId },
    });
  });

  function required(name: string): Action {
    const action = actions[name];
    if (!action) throw new TypeError(`Missing action ${name}`);
    return action;
  }

  describe("MNT-SEC-011 authorization TOCTOU exploit", () => {
    it("rejects suspension between preflight and origin update without writing or auditing", async () => {
      actorMutation = async () => {
        await sql.query("UPDATE \"AdminUser\" SET status = 'SUSPENDED' WHERE id = $1", [actorId]);
      };
      const form = new FormData();
      form.set("locationId", locationId);
      form.set("municipalityCode", "11001");
      form.set("addressLine1", "Dirección atacante 999");
      form.set("phoneE164", "+573009999999");

      const result = await required("updateOriginLocationAction")(
        actionState.initialActionState,
        form,
      );

      expect(mutationObserved, "the mutation never revalidates AdminUser").toBe(true);
      expect(result.status).toBe("error");
      expect(
        (await database.stockLocation.findUniqueOrThrow({ where: { id: locationId } }))
          .addressLine1,
      ).toBe("Dirección original 123");
      expect(await database.adminActionLog.count({ where: { actorAdminUserId: actorId } })).toBe(
        baselineAuditCount,
      );
    });

    it("blocks concurrent origin mutations after suspension commits", async () => {
      actorMutation = async () => {
        await sql.query("UPDATE \"AdminUser\" SET status = 'SUSPENDED' WHERE id = $1", [actorId]);
      };
      const attempts = Array.from({ length: 6 }, (_, index) => {
        const form = new FormData();
        form.set("locationId", locationId);
        form.set("municipalityCode", "11001");
        form.set("addressLine1", `Dirección concurrente ${index + 10}`);
        form.set("phoneE164", "+573000000009");
        return required("updateOriginLocationAction")(actionState.initialActionState, form);
      });

      const results = await Promise.all(attempts);

      const succeeded = results.filter((result) => result.status === "success");
      const rejected = results.filter((result) => result.status === "error");
      expect(succeeded.length).toBeLessThanOrEqual(5);
      expect(rejected.length).toBeGreaterThanOrEqual(1);
      expect(mutationObserved).toBe(true);
      expect(
        (await database.stockLocation.findUniqueOrThrow({ where: { id: locationId } }))
          .addressLine1,
      ).toMatch(/^Dirección (?:original 123|concurrente \d+)$/);
      expect(
        await database.adminActionLog.count({ where: { actorAdminUserId: actorId } }),
      ).toBeLessThanOrEqual(baselineAuditCount + 5);
    });

    it("rejects soft deletion between provider synchronization and commit", async () => {
      actorMutation = async () => {
        await sql.query('UPDATE "AdminUser" SET "deletedAt" = CURRENT_TIMESTAMP WHERE id = $1', [
          actorId,
        ]);
      };
      const form = new FormData();
      form.set("locationId", locationId);

      const result = await required("syncOriginFromAveonlineAction")(
        actionState.initialActionState,
        form,
      );

      expect(mutationObserved, "the synchronization never revalidates AdminUser").toBe(true);
      expect(result.status).toBe("error");
      expect(
        (await database.stockLocation.findUniqueOrThrow({ where: { id: locationId } }))
          .addressLine1,
      ).toBe("Dirección original 123");
      expect(await database.adminActionLog.count({ where: { actorAdminUserId: actorId } })).toBe(
        baselineAuditCount,
      );
    });

    it("rejects downgrade to a role that retains fulfillment:write but cannot manage zones", async () => {
      actorMutation = async () => {
        await sql.query("UPDATE \"AdminUser\" SET role = 'FULFILLMENT' WHERE id = $1", [actorId]);
      };
      const form = new FormData();
      form.set("enabled", "false");

      const result = await required("toggleOwnCarrierAction")(actionState.initialActionState, form);

      expect(mutationObserved, "the settings mutation never revalidates AdminUser").toBe(true);
      expect(result.status).toBe("error");
      expect(
        (await database.storeSettings.findUniqueOrThrow({ where: { key: "default" } }))
          .shippingConfig,
      ).toEqual({});
      expect(await database.adminActionLog.count({ where: { actorAdminUserId: actorId } })).toBe(
        baselineAuditCount,
      );
    });
  });
}
