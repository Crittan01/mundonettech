import AxeBuilder from "@axe-core/playwright";
import { randomBytes, randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";

import { createTimeoutToken } from "../packages/core/dist/index.js";
import { createDatabaseClient } from "../packages/db/dist/index.js";
import {
  createSupabaseFixtureSession,
  encodeSupabaseFixtureCookie,
} from "../scripts/lib/supabase-auth-fixture.mjs";

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54422/postgres";
const runSuffix = randomUUID().slice(0, 8);
let db: ReturnType<typeof createDatabaseClient>;
let admin: { id: string; authUserId: string; email: string };
let cmsAdmin: { id: string; authUserId: string; email: string };
let customer: { id: string; email: string };

function secret(): Buffer {
  const value = process.env.SESSION_TIMEOUT_SECRET;
  if (!value) throw new Error("SESSION_TIMEOUT_SECRET is required for authenticated E2E.");
  return Buffer.from(value, "base64");
}

async function authenticate(
  page: Page,
  profile: { authUserId: string; email: string },
  kind: "admin" | "customer" = "admin",
) {
  await page.context().clearCookies();
  const session = createSupabaseFixtureSession({
    subject: profile.authUserId,
    email: profile.email,
    factorId: randomUUID(),
    aal: "aal2",
    mfaAgeSeconds: 30,
  });
  const activity = createTimeoutToken({
    kind,
    subject: profile.authUserId,
    secret: secret(),
    idleSeconds: kind === "admin" ? 1800 : 2_592_000,
    absoluteSeconds: kind === "admin" ? 43_200 : 2_592_000,
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.setCookie", {
    name: `__Host-${kind}_activity`,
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
      name: `${kind}_activity`,
      value: activity,
      url: "http://127.0.0.1:4110/",
      httpOnly: true,
      sameSite: "Strict",
    },
    {
      name: "sb-127-auth-token",
      value: encodeSupabaseFixtureCookie(session),
      url: "http://127.0.0.1:4110/",
      httpOnly: true,
      sameSite: "Strict",
    },
  ]);
}

async function expectAccessible(page: Page) {
  const report = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(report.violations).toEqual([]);
}

test.beforeAll(async () => {
  db = createDatabaseClient({ databaseUrl, maxConnections: 8 });
  const [adminRecord, cmsRecord, customerRecord] = await Promise.all([
    db.adminUser.create({
      data: {
        authUserId: randomUUID(),
        email: `lifecycle-admin-${randomUUID()}@example.test`,
        displayName: "Administrador lifecycle E2E",
        role: "SUPERADMIN",
        status: "ACTIVE",
      },
    }),
    db.adminUser.create({
      data: {
        authUserId: randomUUID(),
        email: `lifecycle-cms-${randomUUID()}@example.test`,
        displayName: "Editor sin lifecycle E2E",
        role: "CMS_EDITOR",
        status: "ACTIVE",
      },
    }),
    db.customer.create({
      data: {
        authUserId: randomUUID(),
        email: `lifecycle-customer-${randomUUID()}@example.test`,
        givenName: "Cliente Lifecycle",
        status: "ACTIVE",
      },
    }),
  ]);
  admin = { id: adminRecord.id, authUserId: adminRecord.authUserId!, email: adminRecord.email };
  cmsAdmin = { id: cmsRecord.id, authUserId: cmsRecord.authUserId!, email: cmsRecord.email };
  customer = { id: customerRecord.id, email: customerRecord.email };
  await db.consent.create({
    data: {
      customerId: customer.id,
      purpose: "MARKETING_EMAIL",
      status: "GRANTED",
      source: "e2e-lifecycle",
      policyVersion: "2026-01",
      proofHash: randomBytes(32),
    },
  });
});

test.afterAll(async () => {
  await db?.$disconnect();
});

test("admin creates, activates and executes a consented lifecycle journey end to end", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  await authenticate(page, admin);
  const segmentName = `Prospectos lifecycle ${runSuffix}`;
  await page.goto("/admin/segmentos");
  await expect(page.getByRole("heading", { name: "Segmentos y consentimiento" })).toBeVisible();
  await expectAccessible(page);
  const openNewSegment = page.getByRole("button", { name: "Nuevo segmento", exact: true });
  await expect(openNewSegment).toBeEnabled();
  await openNewSegment.click();
  const segmentDrawer = page.getByTestId("segment-create-drawer");
  await segmentDrawer.locator("#segment-new-name").fill(segmentName);
  await segmentDrawer
    .getByLabel("Descripción y finalidad")
    .fill(
      "Dar la bienvenida a cuentas que autorizaron comunicaciones y aún no tienen compras pagadas.",
    );
  await segmentDrawer.getByLabel("Clase RFM").selectOption("PROSPECT");
  await segmentDrawer.getByRole("button", { name: "Crear segmento", exact: true }).click();
  await expect(segmentDrawer.getByText("Segmento creado en borrador.")).toBeVisible();
  const segment = await db.customerSegment.findUniqueOrThrow({
    where: { id: (await db.customerSegment.findFirstOrThrow({ where: { name: segmentName } })).id },
  });
  await page.goto(`/admin/segmentos?segmento=${segment.id}`);
  await page.getByRole("button", { name: "Activar y sellar" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Confirmar activación", exact: true })
    .click();
  await expect(page.getByText("Segmento activado y sellado.")).toBeVisible();
  await page.getByRole("button", { name: "Evaluar miembros ahora" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Confirmar evaluación", exact: true })
    .click();
  await expect(page.getByText(/Evaluación completada: 1 entradas, 0 salidas/)).toBeVisible();
  await expect(page.getByText("Cumple los criterios y tiene consentimiento")).toBeVisible();
  await expectAccessible(page);

  const journeyName = `Bienvenida lifecycle ${runSuffix}`;
  await page.goto("/admin/lifecycle");
  const openNewJourney = page.getByRole("button", { name: "Nuevo recorrido", exact: true });
  await expect(openNewJourney).toBeEnabled();
  await openNewJourney.click();
  const journeyDrawer = page.getByTestId("lifecycle-journey-create-drawer");
  await journeyDrawer.locator("#journey-new-name").fill(journeyName);
  await journeyDrawer.getByLabel("Segmento de entrada").selectOption(segment.id);
  await journeyDrawer
    .getByLabel("Objetivo del recorrido")
    .fill("Presentar la cuenta y sus beneficios.");
  await journeyDrawer.getByRole("button", { name: "Crear recorrido", exact: true }).click();
  await expect(journeyDrawer.getByText("Recorrido creado en borrador.")).toBeVisible();
  const journey = await db.lifecycleJourney.findFirstOrThrow({ where: { name: journeyName } });
  await page.goto(`/admin/lifecycle?journey=${journey.id}`);
  await page.getByRole("button", { name: "Activar y sellar" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Confirmar activación", exact: true })
    .click();
  await expect(page.getByText("Recorrido activado y sellado.")).toBeVisible();

  const response = await request.post("/api/jobs/orders", {
    headers: {
      authorization: `Bearer ${process.env.ORDER_CRON_SECRET ?? "e2e-order-scheduler-secret-32-chars-ok"}`,
    },
  });
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.lifecycle.enrolled).toBeGreaterThanOrEqual(1);
  expect(body.lifecycle.dispatched).toBeGreaterThanOrEqual(1);
  const enrollment = await db.lifecycleEnrollment.findFirstOrThrow({
    where: { journeyId: journey.id, customerId: customer.id },
  });
  const message = await db.lifecycleMessage.findFirstOrThrow({
    where: { enrollmentId: enrollment.id },
  });
  expect(message.status).toBe("DISPATCHING");
  expect(message.dispatchVersion).toBe(1);
  const events = await db.domainOutbox.findMany({
    where: {
      eventType: { startsWith: "lifecycle." },
      OR: [{ aggregateId: enrollment.id }, { aggregateId: message.id }],
    },
  });
  expect(events).toHaveLength(2);
  for (const event of events) {
    expect(JSON.stringify(event.payload)).not.toContain(customer.email);
    expect(JSON.stringify(event.payload)).not.toContain("Cliente Lifecycle");
  }
  await page.reload();
  await expect(page.getByText("En curso", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("En despacho", { exact: true })).toBeVisible();
  await expectAccessible(page);

  await page.goto("/admin/analitica-rfm");
  await expect(page.getByRole("heading", { name: "Analítica RFM y LTV" })).toBeVisible();
  await expect(page.getByText("Sin compra pagada").first()).toBeVisible();
  await expect(page.getByText("Sin compra", { exact: true }).first()).toBeVisible();
  await expectAccessible(page);

  const missingId = "00000000-0000-4000-8000-000000000000";
  const missingSegmentResponse = await page.goto(`/admin/segmentos?segmento=${missingId}`);
  expect(missingSegmentResponse?.status()).toBe(200);
  await expect(
    page.getByText("El segmento solicitado no existe o ya no está disponible."),
  ).toBeVisible();
  await expectAccessible(page);

  const missingJourneyResponse = await page.goto(`/admin/lifecycle?journey=${missingId}`);
  expect(missingJourneyResponse?.status()).toBe(200);
  await expect(
    page.getByText("El recorrido solicitado no existe o ya no está disponible."),
  ).toBeVisible();
  await expectAccessible(page);

  const invalidCursorResponse = await page.goto("/admin/analitica-rfm?cursor=cursor-invalido");
  expect(invalidCursorResponse?.status()).toBe(200);
  await expect(page.getByText("Los filtros o el cursor no son válidos.")).toBeVisible();
  await expectAccessible(page);
});

test("segment money thresholds preserve exact cents and empty values on unchanged saves", async ({
  page,
}) => {
  await authenticate(page, admin);
  const segmentName = `Umbrales exactos ${runSuffix}`;
  await page.goto("/admin/segmentos");
  const openExactSegment = page.getByRole("button", { name: "Nuevo segmento", exact: true });
  await expect(openExactSegment).toBeEnabled();
  await openExactSegment.click();
  const exactCreateDrawer = page.getByTestId("segment-create-drawer");
  await exactCreateDrawer.locator("#segment-new-name").fill(segmentName);
  await exactCreateDrawer.locator("#segment-new-min-ltv").fill("123,45");
  await exactCreateDrawer.locator("#segment-new-max-ltv").fill("123,45");
  await exactCreateDrawer.getByRole("button", { name: "Crear segmento", exact: true }).click();
  await expect(exactCreateDrawer.getByText("Segmento creado en borrador.")).toBeVisible();
  const created = await db.customerSegment.findFirstOrThrow({ where: { name: segmentName } });
  expect(created.definition).toMatchObject({
    minNetLtvCents: "12345",
    maxNetLtvCents: "12345",
  });

  await page.goto(`/admin/segmentos?segmento=${created.id}`);
  const openEditDraft = page.getByRole("button", { name: "Editar borrador", exact: true });
  await expect(openEditDraft).toBeEnabled();
  await openEditDraft.click();
  const editDrawer = page.getByTestId("segment-edit-drawer");
  const editor = editDrawer
    .locator("form")
    .filter({ has: page.locator(`input[name="segmentId"][value="${created.id}"]`) })
    .filter({ has: page.locator('input[name="minNetLtvCents"]') });
  await expect(editor.locator('input[name="minNetLtvCents"]')).toHaveValue("12345");
  await expect(editor.locator('input[name="maxNetLtvCents"]')).toHaveValue("12345");
  await expect(editor.locator(`#segment-${created.id}-min-ltv`)).toHaveValue("123,45");
  await expect(editor.locator(`#segment-${created.id}-max-ltv`)).toHaveValue("123,45");
  await editor.getByRole("button", { name: "Actualizar borrador" }).click();
  await expect(editDrawer.getByText("Segmento actualizado con control de versión.")).toBeVisible();
  const updated = await db.customerSegment.findUniqueOrThrow({ where: { id: created.id } });
  expect(updated.definition).toMatchObject({
    minNetLtvCents: "12345",
    maxNetLtvCents: "12345",
  });
  expect(updated.definition).not.toMatchObject({
    minNetLtvCents: "12300",
    maxNetLtvCents: "12300",
  });

  await page.reload();
  const reopenEditDraft = page.getByRole("button", { name: "Editar borrador", exact: true });
  await expect(reopenEditDraft).toBeEnabled();
  await reopenEditDraft.click();
  await editor.locator(`#segment-${created.id}-min-ltv`).fill("");
  await editor.locator(`#segment-${created.id}-max-ltv`).fill("");
  await editor.getByRole("button", { name: "Actualizar borrador" }).click();
  await expect(editDrawer.getByText("Segmento actualizado con control de versión.")).toBeVisible();
  const emptied = await db.customerSegment.findUniqueOrThrow({ where: { id: created.id } });
  expect(emptied.definition).toMatchObject({ minNetLtvCents: null, maxNetLtvCents: null });
});

test("lifecycle and RFM routes stay closed to roles without their permissions", async ({
  page,
}) => {
  await authenticate(page, cmsAdmin);
  for (const path of ["/admin/segmentos", "/admin/lifecycle", "/admin/analitica-rfm"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/admin\/login\?reason=security/);
    await expect(page.getByRole("heading", { name: "Segmentos y consentimiento" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Recorridos de ciclo de vida" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Analítica RFM y LTV" })).toHaveCount(0);
  }
});
