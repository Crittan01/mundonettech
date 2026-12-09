import AxeBuilder from "@axe-core/playwright";
import { createHash, randomBytes, randomUUID } from "node:crypto";

import { expect, test, type Page, type TestInfo } from "@playwright/test";

import { createTimeoutToken, parseHmacSecret } from "../packages/core/dist/index.js";
import {
  createDatabaseClient,
  NewsletterService,
  SegmentationService,
} from "../packages/db/dist/index.js";
import {
  createSupabaseFixtureSession,
  encodeSupabaseFixtureCookie,
} from "../scripts/lib/supabase-auth-fixture.mjs";

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54422/postgres";

let db: ReturnType<typeof createDatabaseClient>;
let adminProfile: { id: string; authUserId: string; email: string };
let segmentId: string;
let subscriberEmail: string;
let subscriberContactId: string;

function secret(): Buffer {
  const value = process.env.SESSION_TIMEOUT_SECRET;
  if (!value) throw new Error("SESSION_TIMEOUT_SECRET is required for E2E.");
  return Buffer.from(value, "base64");
}

async function authenticateAdmin(page: Page, mfaAgeSeconds = 20) {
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
    secret: secret(),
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
  const admin = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `u4-growth-${randomUUID()}@example.test`,
      displayName: "Admin Crecimiento U4",
      role: "SUPERADMIN",
      status: "ACTIVE",
    },
  });
  adminProfile = { id: admin.id, authUserId: admin.authUserId!, email: admin.email };
  const segment = await new SegmentationService(db).createSegment(
    {
      name: `Segmento base U4 ${randomUUID().slice(0, 8)}`,
      description: "Audiencia para validar recorridos U4.",
      definition: {
        minFrequency: null,
        maxFrequency: null,
        minNetLtvCents: null,
        maxNetLtvCents: null,
        lastPurchaseWithinDays: null,
        lastPurchaseOlderThanDays: null,
        rfmClass: null,
      },
    },
    {
      actorAdminUserId: adminProfile.id,
      requestId: randomUUID(),
      ipHash: Uint8Array.from(randomBytes(32)),
      userAgentHash: null,
    },
  );
  segmentId = segment.id;

  subscriberEmail = `u4-newsletter-${randomUUID()}@example.test`;
  const configuredSecret = process.env.SESSION_TIMEOUT_SECRET;
  if (!configuredSecret) throw new Error("SESSION_TIMEOUT_SECRET is required for E2E.");
  const newsletter = new NewsletterService(db, {
    hmacSecret: Buffer.from(parseHmacSecret(configuredSecret)).toString("base64"),
  });
  const subscriber = await newsletter.subscribe({
    email: subscriberEmail,
    givenName: "Suscriptor U4",
    source: "footer",
    consentAccepted: true,
    ipHash: Uint8Array.from(randomBytes(32)),
    userAgentHash: null,
  });
  subscriberContactId = subscriber.contactId;
});

test.afterAll(async () => {
  if (db && adminProfile) {
    await db.adminUser.update({
      where: { id: adminProfile.id },
      data: { status: "SUSPENDED", deletedAt: new Date() },
    });
  }
  if (db) await db.$disconnect();
});

test("U4 segments validate inline, focus the first error and persist exact integer thresholds", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const name = `Segmento inteligente U4 ${randomUUID().slice(0, 8)}`;
  await authenticateAdmin(page);
  await page.goto("/admin/segmentos", { waitUntil: "domcontentloaded" });
  const openNewSegment = page.getByRole("button", { name: "Nuevo segmento", exact: true });
  await expect(openNewSegment).toBeEnabled();
  await openNewSegment.click();
  const drawer = page.getByTestId("segment-create-drawer");
  const create = drawer.getByRole("button", { name: "Crear segmento", exact: true });
  const nameInput = drawer.locator("#segment-new-name");

  await nameInput.fill("A");
  await create.click();
  await expect(page.locator("#segment-new-name-error")).toContainText("entre 2 y 120 caracteres");
  await expect(nameInput).toBeFocused();
  expect(await db.customerSegment.count({ where: { name } })).toBe(0);

  await nameInput.fill(name);
  const minimum = page.locator("#segment-new-min-frequency");
  const maximum = page.locator("#segment-new-max-frequency");
  await minimum.pressSequentially("1e0");
  await expect(minimum).toHaveValue("10");
  await maximum.fill("5");
  await create.click();
  await expect(page.locator("#segment-new-max-frequency-error")).toContainText("frecuencia máxima");
  await expect(maximum).toBeFocused();
  await minimum.fill("1");
  await maximum.fill("10");

  await page.locator("#segment-new-min-ltv").fill("123,45");
  await page.locator("#segment-new-max-ltv").fill("200");
  await expect(page.locator('input[name="minNetLtvCents"]')).toHaveValue("12345");
  await expect(page.locator('input[name="maxNetLtvCents"]')).toHaveValue("20000");
  await page.locator("#segment-new-within").fill("30");
  await page.locator("#segment-new-older").fill("30");
  await create.click();
  await expect(page.locator("#segment-new-older-error")).toContainText("al menos un día");
  await expect(page.locator("#segment-new-older")).toBeFocused();
  expect(await db.customerSegment.count({ where: { name } })).toBe(0);

  await page.locator("#segment-new-older").fill("15");
  await page
    .locator("#segment-new-description")
    .fill("Comunicaciones consentidas para validar Crecimiento U4.");
  await create.click();
  await expect(page.getByText("Segmento creado en borrador.", { exact: true })).toBeVisible();
  const saved = await db.customerSegment.findFirstOrThrow({ where: { name } });
  expect(saved.definition).toMatchObject({
    minFrequency: 1,
    maxFrequency: 10,
    minNetLtvCents: "12345",
    maxNetLtvCents: "20000",
    lastPurchaseWithinDays: 30,
    lastPurchaseOlderThanDays: 15,
  });
  const audit = await db.adminActionLog.findFirstOrThrow({
    where: {
      actorAdminUserId: adminProfile.id,
      action: "CUSTOMER_SEGMENT_CREATED",
      targetType: "CustomerSegment",
      targetId: saved.id,
    },
  });
  expect(audit.requestId).not.toBeNull();
});

test("U4 lifecycle inserts canonical tokens at the selection, blocks invalid steps and persists a real journey", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const name = `Recorrido inteligente U4 ${randomUUID().slice(0, 8)}`;
  await authenticateAdmin(page);
  await page.goto("/admin/lifecycle", { waitUntil: "domcontentloaded" });
  const openNewJourney = page.getByRole("button", { name: "Nuevo recorrido", exact: true });
  await expect(openNewJourney).toBeEnabled();
  await openNewJourney.click();
  const drawer = page.getByTestId("lifecycle-journey-create-drawer");
  await drawer.locator("#journey-new-name").fill(name);
  await drawer.locator("#journey-new-segment").selectOption(segmentId);
  const subject = drawer.locator("#journey-new-step-0-subject");
  await subject.fill("Hola tienda");
  await subject.evaluate((element: HTMLInputElement) => element.setSelectionRange(5, 11));
  await page.locator("summary").filter({ hasText: "Insertar token en asunto" }).click();
  await page
    .getByRole("button", { name: "Insertar Nombre de la tienda en asunto", exact: true })
    .click();
  await expect(subject).toHaveValue("Hola {{storeName}}");
  await expect(subject).toBeFocused();

  const create = page.getByRole("button", { name: "Crear recorrido", exact: true });
  await subject.fill("{{unknownToken}}");
  await create.click();
  await expect(page.locator("#journey-new-step-0-subject-error")).toContainText("no está admitido");
  await expect(subject).toBeFocused();
  expect(await db.lifecycleJourney.count({ where: { name } })).toBe(0);

  await subject.fill("Bienvenida {{customerFirstName}}");
  await page.getByRole("button", { name: "Añadir paso", exact: true }).click();
  await page.locator("#journey-new-step-0-offset").fill("60");
  await page.locator("#journey-new-step-1-offset-unit").selectOption("minutes");
  await page.locator("#journey-new-step-1-offset").fill("60");
  await create.click();
  await expect(page.locator("#journey-new-step-1-offset-error")).toContainText(
    "mayor que la del paso anterior",
  );
  await expect(page.locator("#journey-new-step-1-offset")).toBeFocused();
  expect(await db.lifecycleJourney.count({ where: { name } })).toBe(0);

  await page.locator("#journey-new-step-1-offset").fill("1440");
  await create.click();
  await expect(page.getByText("Recorrido creado en borrador.", { exact: true })).toBeVisible();
  const saved = await db.lifecycleJourney.findFirstOrThrow({
    where: { name },
    include: { steps: { orderBy: { position: "asc" } } },
  });
  expect(saved.status).toBe("DRAFT");
  expect(saved.steps.map((step) => step.offsetMinutes)).toEqual([60, 1440]);
  expect(saved.steps[0]?.subject).toBe("Bienvenida {{customerFirstName}}");
  for (const step of saved.steps) {
    expect(step.variables).toContain("unsubscribeUrl");
    expect(step.variables).not.toContain("unknownToken");
  }
  const audit = await db.adminActionLog.findFirstOrThrow({
    where: {
      actorAdminUserId: adminProfile.id,
      action: "LIFECYCLE_JOURNEY_CREATED",
      targetType: "LifecycleJourney",
      targetId: saved.id,
    },
  });
  expect(audit.requestId).not.toBeNull();
});

test("U4 newsletter filters through the server and preserves MFA, suppression and audit on unsubscribe", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await authenticateAdmin(page);
  await page.goto("/admin/newsletter", { waitUntil: "domcontentloaded" });
  expect(await page.content()).not.toContain(subscriberEmail);
  await page.getByLabel("Buscar suscriptores", { exact: true }).fill(subscriberEmail);
  await page.getByRole("button", { name: "Filtrar", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/newsletter\?q=u4-newsletter-/);
  await expect(
    page.locator(`input[name="contactId"][value="${subscriberContactId}"]`).first(),
  ).toBeAttached();
  await page.getByRole("button", { name: /Dar de baja \(MFA\)/ }).click();
  const confirmation = page.getByRole("alertdialog");
  await expect(confirmation).toContainText("supresión duradera RFC 8058");
  await confirmation.getByRole("button", { name: "Confirmar baja", exact: true }).click();
  await expect(page.getByText("Dado de baja", { exact: true })).toBeVisible();
  await expect
    .poll(async () =>
      db.emailSuppression.count({
        where: {
          topic: "newsletter",
          recipientHash: createHash("sha256").update(subscriberEmail, "utf8").digest(),
          reason: "MANUAL",
        },
      }),
    )
    .toBe(1);
  const audit = await db.adminActionLog.findFirstOrThrow({
    where: {
      actorAdminUserId: adminProfile.id,
      action: "NEWSLETTER_SUBSCRIBER_UNSUBSCRIBED",
      targetType: "Contact",
      targetId: subscriberContactId,
    },
  });
  expect(audit.requestId).not.toBeNull();
});

const growthRoutes = [
  {
    name: "segments",
    route: "/admin/segmentos",
    tabs: ["Segmentos", "Detalle y evidencia"],
  },
  {
    name: "lifecycle",
    route: "/admin/lifecycle",
    tabs: ["Recorridos", "Detalle y mensajes"],
  },
  {
    name: "loyalty",
    route: "/admin/fidelizacion",
    tabs: ["Movimientos", "Referidos"],
  },
  {
    name: "newsletter",
    route: "/admin/newsletter",
    tabs: ["Suscriptores", "Consentimiento y bajas"],
  },
] as const;

for (const item of growthRoutes) {
  test(`U4 ${item.name} tabs stay mounted, accessible and without overflow at 375px and 1440px`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(300_000);
    await authenticateAdmin(page);
    await page.goto(item.route, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("tab")).toHaveCount(item.tabs.length);
    await expect(page.locator('[role="tabpanel"]')).toHaveCount(item.tabs.length);
    const tabLocators = item.tabs.map((label) =>
      page.getByRole("tab", { name: new RegExp(`^${label}(?: |$)`) }),
    );
    const firstTab = tabLocators[0]!;
    const secondTab = tabLocators[1]!;
    await firstTab.focus();
    await firstTab.press("ArrowRight");
    await expect(secondTab).toHaveAttribute("aria-selected", "true");
    await expect(secondTab).toBeFocused();
    await secondTab.press("Home");
    await expect(firstTab).toHaveAttribute("aria-selected", "true");

    for (const viewport of [
      { width: 375, height: 812, label: "375px" },
      { width: 1440, height: 900, label: "1440px" },
    ]) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      for (const [index, label] of item.tabs.entries()) {
        const tab = tabLocators[index]!;
        await tab.click();
        await expect(tab).toHaveAttribute("aria-selected", "true");
        const panelId = await tab.getAttribute("aria-controls");
        expect(panelId).toBeTruthy();
        await expect(page.locator(`[id="${panelId}"]`)).toBeVisible();
        const visibleText = await page.locator("#admin-content").innerText();
        expect(visibleText).not.toMatch(/centavos|\bbps\b|puntos básicos/i);
        await expectAccessibleAndNoOverflow(page, `${item.name} ${label} ${viewport.label}`);
      }
      await capture(page, testInfo, `admin-u4-${item.name}-${viewport.label}`);
    }
  });
}
