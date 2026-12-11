import AxeBuilder from "@axe-core/playwright";
import { randomBytes, randomUUID } from "node:crypto";

import { expect, test, type Page, type TestInfo } from "@playwright/test";

import { createTimeoutToken } from "../packages/core/dist/index.js";
import { createDatabaseClient } from "../packages/db/dist/index.js";
import {
  createSupabaseFixtureSession,
  encodeSupabaseFixtureCookie,
} from "../scripts/lib/supabase-auth-fixture.mjs";

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54422/postgres";

let db: ReturnType<typeof createDatabaseClient>;
let adminProfile: { id: string; authUserId: string; email: string };
const targetProfileIds = new Set<string>();
const credentialAccountNames = new Set<string>();

async function authenticateAdmin(page: Page, mfaAgeSeconds = 20) {
  const secret = process.env.SESSION_TIMEOUT_SECRET;
  if (!secret) throw new Error("SESSION_TIMEOUT_SECRET is required for E2E.");
  await page.context().clearCookies();
  const session = createSupabaseFixtureSession({
    subject: adminProfile.authUserId,
    email: adminProfile.email,
    factorId: randomUUID(),
    aal: "aal2",
    hasVerifiedFactor: true,
    mfaAgeSeconds,
  });
  const activity = createTimeoutToken({
    kind: "admin",
    subject: adminProfile.authUserId,
    secret: Buffer.from(secret, "base64"),
    idleSeconds: 1800,
    absoluteSeconds: 43_200,
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.setCookie", {
    name: "__Host-admin_activity",
    value: activity,
    domain: "127.0.0.1",
    path: "/",
    httpOnly: true,
    secure: true,
    sameSite: "Strict",
    sourceScheme: "Secure",
  });
  await cdp.detach();
  await page.context().addCookies([
    {
      name: "sb-127-auth-token",
      value: encodeSupabaseFixtureCookie(session),
      domain: "127.0.0.1",
      path: "/",
      httpOnly: true,
      sameSite: "Strict",
    },
    {
      name: "admin_activity",
      value: activity,
      domain: "127.0.0.1",
      path: "/",
      httpOnly: true,
      sameSite: "Strict",
    },
  ]);
}

async function expectAccessibleAndNoOverflow(page: Page, label: string) {
  const report = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(report.violations, `${label} axe violations`).toEqual([]);
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(
    overflow.scrollWidth,
    `${label} horizontal overflow (${overflow.scrollWidth} > ${overflow.clientWidth})`,
  ).toBeLessThanOrEqual(overflow.clientWidth);
}

async function capture(page: Page, testInfo: TestInfo, name: string) {
  const path = testInfo.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: true });
  await testInfo.attach(name, { path, contentType: "image/png" });
}

test.beforeAll(async () => {
  db = createDatabaseClient({ databaseUrl, maxConnections: 4 });
  adminProfile = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `u4-governance-${randomUUID()}@example.test`,
      displayName: "Admin Gobierno U4",
      role: "SUPERADMIN",
      status: "ACTIVE",
    },
  });
  await db.securityEvent.createMany({
    data: [
      {
        adminUserId: adminProfile.id,
        eventType: "ADMIN_STEP_UP_VERIFIED",
        ipHash: randomBytes(32),
      },
      {
        adminUserId: adminProfile.id,
        eventType: "ADMIN_LOGIN_SUCCEEDED",
        ipHash: randomBytes(32),
      },
    ],
  });
  await db.adminActionLog.create({
    data: {
      actorAdminUserId: adminProfile.id,
      targetAdminUserId: adminProfile.id,
      action: "ADMIN_USER_UPDATED",
      targetType: "AdminUser",
      targetId: adminProfile.id,
      requestId: randomUUID(),
      ipHash: randomBytes(32),
      metadata: { source: "u4_governance_fixture" },
      selfDealing: true,
    },
  });
});

test.afterAll(async () => {
  if (db) {
    if (credentialAccountNames.size > 0) {
      await db.integrationCredential.updateMany({
        where: { accountName: { in: [...credentialAccountNames] } },
        data: { revokedAt: new Date() },
      });
    }
    if (targetProfileIds.size > 0) {
      await db.adminUser.updateMany({
        where: { id: { in: [...targetProfileIds] } },
        data: { deletedAt: new Date() },
      });
    }
    if (adminProfile) {
      await db.adminUser.update({
        where: { id: adminProfile.id },
        data: { status: "SUSPENDED", deletedAt: new Date() },
      });
    }
    await db.$disconnect();
  }
});

test("U4 vault guides validate inline and seal Wompi without contacting a provider", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const accountName = `U4 bóveda ${randomUUID()}`;
  credentialAccountNames.add(accountName);
  const suffix = randomUUID().replaceAll("-", "");
  const credentials = {
    publicKey: `pub_test_${suffix}`,
    privateKey: `prv_test_${suffix}`,
    integritySecret: `test_integrity_${suffix}`,
    eventsSecret: `test_events_${suffix}`,
  };
  await authenticateAdmin(page);
  await page.goto("/admin/integraciones?tab=conexiones", { waitUntil: "domcontentloaded" });

  const connectWompiButton = page.getByRole("button", {
    name: /^(?:Conectar Wompi|Otra cuenta de Wompi)$/,
  });
  await expect(connectWompiButton).toBeEnabled();
  await connectWompiButton.click();
  const wompi = page.getByTestId("integration-drawer-wompi");
  await expect(wompi.getByText("Guía de conexión: Wompi · Web Checkout")).toBeVisible();
  await expect(wompi.getByText("Qué necesitas", { exact: true })).toBeVisible();
  await expect(wompi.getByText("Dónde obtenerla", { exact: true })).toBeVisible();
  await expect(wompi.getByText("Impacto operativo", { exact: true })).toBeVisible();
  await wompi.getByLabel("Nombre operativo de la cuenta").fill(accountName);
  await wompi.getByLabel("Llave pública Wompi").fill(credentials.publicKey);
  await wompi.getByRole("button", { name: "Continuar", exact: true }).click();
  await wompi.getByLabel("Llave privada Wompi", { exact: true }).fill("corta");
  await wompi.getByRole("button", { name: "Continuar", exact: true }).click();
  await expect(wompi.locator("#wompi-private-key-error")).toContainText("demasiado corto");
  await expect(wompi.getByLabel("Llave privada Wompi", { exact: true })).toBeFocused();
  expect(await db.integrationCredential.count({ where: { accountName } })).toBe(0);

  await wompi.getByLabel("Llave privada Wompi", { exact: true }).fill(credentials.privateKey);
  await wompi
    .getByLabel("Secreto de integridad", { exact: true })
    .fill(credentials.integritySecret);
  await wompi.getByLabel("Secreto de eventos", { exact: true }).fill(credentials.eventsSecret);
  await wompi.getByRole("button", { name: "Continuar", exact: true }).click();
  await wompi.getByLabel(/Confirmo que las llaves/).check();
  await wompi.getByRole("button", { name: "Cifrar y guardar credencial" }).click();
  await expect(wompi.getByText("Credencial cifrada y registrada en LOCAL.")).toBeVisible();
  await wompi.getByRole("button", { name: "Cerrar panel lateral" }).click();
  await expect(wompi).toBeHidden();
  const wompiStatusTile = page.getByTestId("integration-status-wompi");
  await expect(wompiStatusTile).toContainText("Conectado");
  await expect(wompiStatusTile.getByRole("button", { name: "Probar conexión" })).toBeVisible();
  await expect(wompiStatusTile.getByRole("button", { name: "Rotar secretos" })).toBeVisible();
  await expect(wompiStatusTile.getByRole("button", { name: "Conectar Wompi" })).toHaveCount(0);
  const credential = await db.integrationCredential.findFirstOrThrow({
    where: { provider: "wompi", accountName, environment: "LOCAL" },
  });
  expect(credential.nonce).toHaveLength(12);
  expect(credential.authTag).toHaveLength(16);
  const serializedCredential = JSON.stringify(credential);
  expect(serializedCredential).not.toContain(credentials.privateKey);
  expect(serializedCredential).not.toContain(credentials.integritySecret);
  expect(serializedCredential).not.toContain(credentials.eventsSecret);
  const audit = await db.adminActionLog.findFirstOrThrow({
    where: { targetId: credential.id, action: "INTEGRATION_CREDENTIAL_CREATED" },
  });
  expect(audit.metadata).not.toHaveProperty("accountName");
  expect(JSON.stringify(audit.metadata)).not.toContain(credentials.privateKey);

  await page.getByRole("tab", { name: "Credenciales registradas", exact: true }).click();
  await expect(page.getByText(`Credencial ${credential.id}`, { exact: true })).toBeVisible();
  expect(page.url()).not.toContain(credentials.privateKey);
  expect(await page.content()).not.toContain(credentials.integritySecret);
  expect(await page.content()).not.toContain(credentials.eventsSecret);

  await page.getByRole("tab", { name: "Conexiones y guías", exact: true }).click();
  const geminiCard = page.getByTestId("integration-status-gemini");
  await expect(geminiCard).toContainText("Sin configurar");
  await geminiCard.getByRole("button", { name: "Conectar Gemini", exact: true }).click();
  const geminiDrawer = page.getByTestId("integration-drawer-gemini");
  await expect(
    geminiDrawer.getByText("Guía de conexión: Gemini · Copiloto B2B sin PII"),
  ).toBeVisible();
  await geminiDrawer.getByLabel("Nombre operativo de la integración").fill(`U4 Gemini ${suffix}`);
  await geminiDrawer.getByLabel("Llave API de Gemini").fill(`AIza${suffix}`);
  await geminiDrawer.getByLabel("Modelo habilitado").fill("gemini-2.5-flash");
  await geminiDrawer.getByLabel("Base oficial de modelos").fill("https://example.com/models");
  await geminiDrawer.getByRole("button", { name: "Cifrar y guardar credencial" }).click();
  await expect(geminiDrawer.locator("#gemini-apiUrl-new-error")).toContainText("base oficial");
  await expect(geminiDrawer.getByLabel("Base oficial de modelos")).toBeFocused();
  expect(
    await db.integrationCredential.count({ where: { accountName: `U4 Gemini ${suffix}` } }),
  ).toBe(0);
  await geminiDrawer.getByRole("button", { name: "Cerrar panel lateral" }).click();
  await expect(geminiDrawer).toBeHidden();

  await page
    .getByTestId("integration-status-dian")
    .getByRole("button", { name: /^(?:Conectar DIAN|Rotar secretos)$/ })
    .click();
  const operational = page.getByTestId("integration-drawer-dian");
  await expect(
    operational.getByText("Guía de conexión: Proveedor autorizado DIAN · Facturación electrónica"),
  ).toBeVisible();
  const dane = operational.getByLabel("Municipio y departamento DANE del emisor");
  await dane.fill("bogota");
  await dane.press("ArrowDown");
  await dane.press("Enter");
  await expect(operational.locator('input[name="issuerMunicipalityCode"]')).toHaveValue("11001");
  await expect(operational.locator('input[name="issuerDepartmentCode"]')).toHaveValue("11");
  const [department, municipality] = await Promise.all([
    db.daneDepartment.findUniqueOrThrow({ where: { code: "11" }, select: { name: true } }),
    db.daneMunicipality.findUniqueOrThrow({ where: { code: "11001" }, select: { name: true } }),
  ]);
  await expect(operational.locator('input[name="issuerDepartmentName"]')).toHaveValue(
    department.name,
  );
  await expect(operational.locator('input[name="issuerMunicipalityName"]')).toHaveValue(
    municipality.name,
  );
});

test("U4 admin users block invalid email and persist a safe role change with audit", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const suffix = randomUUID();
  const displayName = `Invitado U4 ${suffix}`;
  const target = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `u4-target-${suffix}@example.test`,
      displayName,
      role: "CUSTOMER_SUPPORT",
      status: "INVITED",
    },
  });
  targetProfileIds.add(target.id);
  await authenticateAdmin(page);
  await page.goto(`/admin/usuarios?q=${encodeURIComponent(displayName)}`, {
    waitUntil: "domcontentloaded",
  });

  await page.getByTestId("admin-user-invite-open").click();
  const invitation = page.getByTestId("admin-user-invite-drawer");
  const email = invitation.getByLabel("Correo del administrador");
  await email.fill("correo-invalido");
  await invitation.getByLabel("Nombre para identificar la cuenta").fill("Nombre U4");
  await invitation.getByRole("button", { name: "Enviar invitación" }).click();
  await expect(invitation.locator("#invite-email-error")).toContainText("correo completo");
  await expect(email).toBeFocused();
  expect(await db.adminUser.count({ where: { email: "correo-invalido" } })).toBe(0);
  await email.fill(" Laura@Example.TEST ");
  await expect(email).toHaveValue("laura@example.test");
  await invitation.getByRole("button", { name: "Cerrar invitación de administrador" }).click();
  await expect(invitation).toBeHidden();

  const row = page.getByTestId(`admin-user-row-${target.id}`);
  await expect(row).toHaveCount(1);
  await row.getByRole("button", { name: "Gestionar" }).click();
  const editDrawer = page.getByTestId("admin-user-edit-drawer");
  await editDrawer.getByLabel("Nuevo rol").selectOption("CMS_EDITOR");
  await expect(editDrawer.getByLabel("Nuevo estado")).toHaveValue("INVITED");
  await editDrawer.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(
    editDrawer.getByText("Administrador actualizado y cambio registrado en auditoría."),
  ).toBeVisible();
  await expect
    .poll(async () => (await db.adminUser.findUniqueOrThrow({ where: { id: target.id } })).role)
    .toBe("CMS_EDITOR");
  const updated = await db.adminUser.findUniqueOrThrow({ where: { id: target.id } });
  expect(updated.status).toBe("INVITED");
  const audit = await db.adminActionLog.findFirstOrThrow({
    where: {
      actorAdminUserId: adminProfile.id,
      targetAdminUserId: target.id,
      action: "ADMIN_USER_UPDATED",
    },
  });
  expect(audit.metadata).toMatchObject({
    previousRole: "CUSTOMER_SUPPORT",
    role: "CMS_EDITOR",
    status: "INVITED",
  });

  await page.goto(`/admin/usuarios?q=${"x".repeat(101)}`, { waitUntil: "domcontentloaded" });
  await expect(page.locator("#user-search-error")).toContainText("100 caracteres");
  await expect(page.getByText("Revisa los filtros", { exact: true })).toBeVisible();
});

test("U4 audit and security filters validate inline and query real persisted events", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await authenticateAdmin(page);
  await page.goto("/admin/auditoria", { waitUntil: "domcontentloaded" });
  const action = page.getByLabel("Acción", { exact: true });
  await action.fill("BAD-ACTION");
  await page.getByRole("button", { name: "Aplicar filtros" }).click();
  await expect(page.locator("#audit-action-error")).toContainText("mayúsculas");
  await expect(action).toBeFocused();
  await action.fill("ADMIN_USER_UPDATED");
  await page.getByLabel("Desde", { exact: true }).fill("2026-12-02");
  await page.getByLabel("Hasta", { exact: true }).fill("2026-12-01");
  await page.getByRole("button", { name: "Aplicar filtros" }).click();
  await expect(page.locator("#audit-to-error")).toContainText("no puede ser posterior");
  await expect(page.getByLabel("Hasta", { exact: true })).toBeFocused();
  await page.getByLabel("Desde", { exact: true }).fill("2020-01-01");
  await page.getByLabel("Hasta", { exact: true }).fill("2099-12-31");
  await page.getByLabel("Autogestión", { exact: true }).selectOption("true");
  await page.getByRole("button", { name: "Aplicar filtros" }).click();
  await expect(page).toHaveURL(/action=ADMIN_USER_UPDATED/);
  await expect(page).toHaveURL(/selfDealing=true/);
  await expect(page.getByText("Autogestión detectada", { exact: true }).first()).toBeVisible();

  await db.securityEvent.create({
    data: {
      eventType: "WEBHOOK_WOMPI_SIGNATURE_REJECTED",
      ipHash: randomBytes(32),
      occurrences: 5,
      metadata: { provider: "wompi", reason: "INVALID_SIGNATURE" },
    },
  });
  await page.getByRole("link", { name: "Eventos de seguridad", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/auditoria\?tab=eventos/);
  await page.getByLabel("Tipo de evento").selectOption("WEBHOOK_WOMPI_SIGNATURE_REJECTED");
  await page.getByRole("button", { name: "Aplicar filtros" }).click();
  await expect(page).toHaveURL(/eventType=WEBHOOK_WOMPI_SIGNATURE_REJECTED/);
  const securityEventsTable = page.getByRole("region", { name: "Tabla de eventos de seguridad" });
  await expect(
    securityEventsTable.getByText("Firma rechazada en webhook de Wompi", { exact: true }).first(),
  ).toBeVisible();
  await securityEventsTable.getByRole("button", { name: "Metadatos" }).first().click();
  await expect(page.getByTestId("security-event-metadata-drawer")).toContainText(
    "INVALID_SIGNATURE",
  );
  await expect(page.getByTestId("security-event-metadata-drawer")).not.toContainText("ipHash");
  await page.getByRole("button", { name: "Cerrar detalle de evento de seguridad" }).click();

  await page.goto("/admin/seguridad?tab=actividad", { waitUntil: "domcontentloaded" });
  await page.getByLabel("Tipo de evento").selectOption("ADMIN_STEP_UP_VERIFIED");
  await page.getByLabel("Desde", { exact: true }).fill("2020-01-01");
  await page.getByLabel("Hasta", { exact: true }).fill("2099-12-31");
  await page.getByRole("button", { name: "Aplicar filtros" }).click();
  await expect(page).toHaveURL(/eventType=ADMIN_STEP_UP_VERIFIED/);
  const securityRows = page.locator("li").filter({ has: page.locator("time") });
  await expect(securityRows).toHaveCount(1);
  await expect(
    securityRows.getByText("Identidad confirmada (step-up MFA)", { exact: true }),
  ).toBeVisible();
  await expect(
    securityRows.getByText("Inicio de sesión administrativo exitoso", { exact: true }),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "Limpiar filtros", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/seguridad\?tab=actividad$/);
  await expect(
    page.getByRole("tab", { name: "Actividad de seguridad", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("Tipo de evento")).toHaveValue("");
  await expect(securityRows).toHaveCount(2);
  await page.getByLabel("Desde", { exact: true }).fill("2099-12-31");
  await page.getByLabel("Hasta", { exact: true }).fill("2020-01-01");
  await page.getByRole("button", { name: "Aplicar filtros" }).click();
  await expect(page.locator("#security-to-error")).toContainText("no puede ser posterior");
  await expect(page.getByLabel("Hasta", { exact: true })).toBeFocused();

  await page.goto("/admin/seguridad?tab=actividad&eventType=UNKNOWN", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.locator("#security-event-type-error")).toContainText("evento válido");
  await expect(page.getByText("Revisa los filtros de actividad", { exact: true })).toBeVisible();
});

test("U4 governance tabs pass WCAG 2.1 AA and avoid overflow at 375px and 1440px", async ({
  page,
}, testInfo) => {
  test.setTimeout(300_000);
  await authenticateAdmin(page);
  await page.goto("/admin/integraciones?tab=conexiones", { waitUntil: "domcontentloaded" });
  const connectionTab = page.getByRole("tab", { name: "Conexiones y guías", exact: true });
  const metaTab = page.getByRole("tab", { name: "Meta y eventos", exact: true });
  const credentialsTab = page.getByRole("tab", {
    name: "Credenciales registradas",
    exact: true,
  });
  await expect(page.getByRole("tab")).toHaveCount(3);
  await connectionTab.focus();
  await connectionTab.press("ArrowRight");
  await expect(metaTab).toHaveAttribute("aria-selected", "true");
  await expect(metaTab).toBeFocused();
  await metaTab.press("End");
  await expect(credentialsTab).toHaveAttribute("aria-selected", "true");
  await credentialsTab.press("Home");
  await expect(connectionTab).toHaveAttribute("aria-selected", "true");

  const integrationTabs = [connectionTab, metaTab, credentialsTab] as const;
  for (const viewport of [
    { width: 375, height: 812, label: "375px" },
    { width: 1440, height: 900, label: "1440px" },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    for (const [index, tab] of integrationTabs.entries()) {
      await tab.click();
      await expect(tab).toHaveAttribute("aria-selected", "true");
      const panelId = await tab.getAttribute("aria-controls");
      expect(panelId).toBeTruthy();
      await expect(page.locator(`[id="${panelId}"]`)).toBeVisible();
      await expectAccessibleAndNoOverflow(page, `Integraciones tab ${index} ${viewport.label}`);
      await capture(page, testInfo, `admin-integraciones-tab-${index}-${viewport.label}`);
    }
  }

  await page.goto("/admin/seguridad", { waitUntil: "domcontentloaded" });
  const securityTabs = ["Protección de tu cuenta", "Actividad de seguridad"] as const;
  for (const viewport of [
    { width: 375, height: 812, label: "375px" },
    { width: 1440, height: 900, label: "1440px" },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    for (const label of securityTabs) {
      const tab = page.getByRole("tab", { name: label, exact: true });
      await tab.click();
      await expect(tab).toHaveAttribute("aria-selected", "true");
      await expectAccessibleAndNoOverflow(page, `${label} ${viewport.label}`);
      await capture(
        page,
        testInfo,
        `admin-seguridad-${label.replaceAll(" ", "-")}-${viewport.label}`,
      );
    }
  }

  for (const route of [
    "/admin/usuarios",
    "/admin/auditoria",
    "/admin/auditoria?tab=eventos",
  ] as const) {
    await page.goto(route, { waitUntil: "domcontentloaded" });
    for (const viewport of [
      { width: 375, height: 812, label: "375px" },
      { width: 1440, height: 900, label: "1440px" },
    ]) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await expectAccessibleAndNoOverflow(page, `${route} ${viewport.label}`);
      await capture(
        page,
        testInfo,
        `${route.replaceAll("/", "-").replaceAll("?", "-").replaceAll("=", "-")}-${viewport.label}`,
      );
    }
  }
});
