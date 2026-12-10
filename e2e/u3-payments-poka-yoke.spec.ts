import AxeBuilder from "@axe-core/playwright";
import { randomBytes, randomUUID } from "node:crypto";

import { expect, test, type Page, type TestInfo } from "@playwright/test";

test.describe.configure({ mode: "serial" });

import { createTimeoutToken } from "../packages/core/dist/index.js";
import {
  createDatabaseClient,
  IntegrationEnvironment,
  PaymentProvider,
} from "../packages/db/dist/index.js";
import { PaymentService, StoreCreditService } from "../packages/integrations/dist/index.js";
import {
  createSupabaseFixtureSession,
  encodeSupabaseFixtureCookie,
} from "../scripts/lib/supabase-auth-fixture.mjs";

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54422/postgres";
const expectedCents = 1_234_500n;
const creditAmountCents = 123_456n;
const creditReason = "Abono real y reversible E2E U3";

interface AdminProfile {
  readonly id: string;
  readonly authUserId: string;
  readonly email: string;
}

let db: ReturnType<typeof createDatabaseClient>;
let admin: AdminProfile;
let readOnlyAdmin: AdminProfile;
let unauthorizedAdmin: AdminProfile;
let customer: { id: string; email: string };
let order: { id: string; orderNumber: string };
let codAttemptId: string;

async function authenticateAdmin(page: Page, mfaAgeSeconds = 20, profile: AdminProfile = admin) {
  const secret = process.env.SESSION_TIMEOUT_SECRET;
  if (!secret) throw new Error("SESSION_TIMEOUT_SECRET is required for E2E.");
  await page.context().clearCookies();
  const session = createSupabaseFixtureSession({
    subject: profile.authUserId,
    email: profile.email,
    factorId: randomUUID(),
    aal: "aal2",
    hasVerifiedFactor: true,
    mfaAgeSeconds,
  });
  const activity = createTimeoutToken({
    kind: "admin",
    subject: profile.authUserId,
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

function paymentAudit(requestId = randomUUID()) {
  return {
    actorAdminUserId: admin.id,
    ipHash: Uint8Array.from(randomBytes(32)),
    userAgentHash: Uint8Array.from(randomBytes(32)),
    requestId,
  };
}

async function creditAccount() {
  return db.storeCreditAccount.findUnique({
    where: { customerId_currency: { customerId: customer.id, currency: "COP" } },
  });
}

async function restoreCreditBalance() {
  const account = await creditAccount();
  if (!account || account.availableCents === 0n) return;
  await new StoreCreditService(db).adjust({
    customerId: customer.id,
    type: "WITHDRAWAL",
    amountCents: account.availableCents,
    operationKey: `admin-credit:u3-cleanup:${randomUUID()}`,
    reason: "Retiro de limpieza financiera E2E U3",
    audit: paymentAudit(),
  });
  expect((await creditAccount())?.availableCents).toBe(0n);
}

test.beforeAll(async () => {
  db = createDatabaseClient({ databaseUrl, maxConnections: 4 });
  const suffix = randomUUID().replaceAll("-", "");
  [admin, readOnlyAdmin, unauthorizedAdmin] = await Promise.all([
    db.adminUser.create({
      data: {
        authUserId: randomUUID(),
        email: `u3-payments-${suffix}@example.test`,
        displayName: "Finanzas U3 E2E",
        role: "SUPERADMIN",
        status: "ACTIVE",
      },
    }),
    db.adminUser.create({
      data: {
        authUserId: randomUUID(),
        email: `u3-payments-read-${suffix}@example.test`,
        displayName: "Lectura pagos U3 E2E",
        role: "CUSTOMER_SUPPORT",
        status: "ACTIVE",
      },
    }),
    db.adminUser.create({
      data: {
        authUserId: randomUUID(),
        email: `u3-payments-denied-${suffix}@example.test`,
        displayName: "Sin acceso pagos U3 E2E",
        role: "CMS_EDITOR",
        status: "ACTIVE",
      },
    }),
  ]);
  customer = await db.customer.create({
    data: {
      authUserId: randomUUID(),
      email: `u3-credit-${suffix}@example.test`,
      givenName: "Cliente",
      familyName: "Reversible U3",
      phoneE164: "+573001112233",
      status: "ACTIVE",
    },
  });
  order = await db.order.create({
    data: {
      orderNumber: `MNT-2026-U3P${suffix.slice(0, 12).toUpperCase()}`,
      customerId: customer.id,
      orderStatus: "CONFIRMED",
      paymentStatus: "UNPAID",
      fulfillmentStatus: "UNFULFILLED",
      fulfillmentMethod: "HOME_DELIVERY",
      shippingCodEligible: true,
      taxRegime: "NO_RESPONSABLE_IVA",
      emailSnapshot: customer.email,
      recipientNameSnapshot: "Cliente Reversible U3",
      phoneE164Snapshot: "+573001112233",
      buyerDocumentTypeSnapshot: "13",
      buyerDocumentNumberSnapshot: "1020304050",
      buyerTaxRegimeSnapshot: "NO_RESPONSABLE_IVA",
      departmentCode: "11",
      departmentNameSnapshot: "Bogotá, D.C.",
      municipalityCode: "11001",
      municipalityNameSnapshot: "Bogotá, D.C.",
      addressLine1Snapshot: "Carrera 7 # 71-21",
      subtotalCents: expectedCents,
      discountCents: 0n,
      taxCents: 0n,
      shippingCents: 0n,
      totalCents: expectedCents,
      confirmedAt: new Date(),
    },
  });
  const attempt = await new PaymentService(db).start({
    orderId: order.id,
    provider: PaymentProvider.COD,
    environment: IntegrationEnvironment.LOCAL,
    idempotencyKey: `u3-cod:${suffix}`,
    identityHashes: {
      EMAIL: Uint8Array.from(randomBytes(32)),
      PHONE: Uint8Array.from(randomBytes(32)),
      DOCUMENT: Uint8Array.from(randomBytes(32)),
    },
  });
  codAttemptId = attempt.id;
});

test.afterAll(async () => {
  if (!db) return;
  try {
    if (admin && customer) await restoreCreditBalance();
  } finally {
    try {
      if (order && codAttemptId) {
        const now = new Date();
        await db.$transaction(async (tx) => {
          await tx.codReconciliation.updateMany({
            where: {
              paymentAttemptId: codAttemptId,
              status: { in: ["PENDING_COLLECTION", "DISCREPANCY"] },
            },
            data: { status: "CANCELLED" },
          });
          await tx.paymentAttempt.updateMany({
            where: {
              id: codAttemptId,
              status: { in: ["REQUIRES_ACTION", "PENDING", "PROCESSING"] },
            },
            data: { status: "CANCELLED", completedAt: now },
          });
          await tx.order.updateMany({
            where: { id: order.id, orderStatus: "CONFIRMED" },
            data: { orderStatus: "CANCELLED", fulfillmentStatus: "CANCELLED", cancelledAt: now },
          });
        });
      }
    } finally {
      if (admin && readOnlyAdmin && unauthorizedAdmin) {
        await db.adminUser.updateMany({
          where: { id: { in: [admin.id, readOnlyAdmin.id, unauthorizedAdmin.id] } },
          data: { status: "SUSPENDED", deletedAt: new Date() },
        });
      }
      await db.$disconnect();
    }
  }
});

test("U3 COD validates invalid money and calculates every live difference without capturing", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  await authenticateAdmin(page);
  await page.goto(`/admin/pagos?estado=COD&q=${encodeURIComponent(order.orderNumber)}`, {
    waitUntil: "domcontentloaded",
  });
  await expect(page.getByRole("tab", { name: /^Recaudo y remesas/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const codCard = page.locator("li").filter({ hasText: order.orderNumber }).first();
  const openCodDrawer = codCard.getByRole("button", { name: "Conciliar remesa" });
  await expect(openCodDrawer).toBeEnabled();
  await openCodDrawer.click();
  const codDrawer = page.getByTestId("payment-drawer-cod");
  const form = codDrawer.locator(
    `form:has(input[name="paymentAttemptId"][value="${codAttemptId}"])`,
  );
  const collected = form.getByLabel("Recaudado (COP)");
  const remitted = form.getByLabel("Remitido (COP)");
  const preview = form.getByRole("region", { name: "Diferencia de conciliación en vivo" });
  const submit = form.getByRole("button", { name: "Registrar y conciliar remesa", exact: true });

  await expect(collected).toHaveValue("12.345");
  await expect(remitted).toHaveValue("12.345");
  await expect(form.locator('input[name="collectedCents"]')).toHaveValue("1234500");
  await expect(form.locator('input[name="remittedCents"]')).toHaveValue("1234500");
  await expect(preview).toContainText("$ 0");
  await expect(preview).toContainText("La remesa quedará conciliada");
  await expect(page.locator("#admin-content")).not.toContainText(customer.email);

  await collected.fill("");
  await collected.pressSequentially("12ab345");
  await expect(collected).toHaveValue("12345");
  await expect(form.locator('input[name="collectedCents"]')).toHaveValue("1234500");
  await collected.fill("");
  await collected.press("Tab");
  await expect(collected).toHaveAttribute("aria-invalid", "true");
  await expect(form.locator(`#collected-${codAttemptId}-error`)).toHaveText(
    "Ingresa un valor en pesos colombianos.",
  );
  await expect(form.locator('input[name="collectedCents"]')).toHaveValue("");
  await expect(preview).toContainText("Pendiente de calcular");
  await expect(submit).toBeDisabled();
  await page.setViewportSize({ width: 375, height: 812 });
  await expectAccessibleAndNoOverflow(page, "U3 COD invalid inline 375px");
  await capture(page, testInfo, "admin-pagos-cod-invalid-375px");

  await collected.fill("13000");
  await expect(form.locator('input[name="collectedCents"]')).toHaveValue("1300000");
  await expect(preview).toContainText("$ 655");
  await expect(preview).toContainText("El recaudado supera lo remitido");
  await remitted.fill("14000");
  await expect(form.locator('input[name="remittedCents"]')).toHaveValue("1400000");
  await expect(preview).toContainText("-$ 1.000");
  await expect(preview).toContainText("Lo remitido supera el recaudado");
  await collected.fill("12000");
  await remitted.fill("12000");
  await expect(preview).toContainText("$ 0");
  await expect(preview).toContainText("al menos uno no coincide con el importe esperado");
  await expect(preview).toContainText("no se acreditará el pago");
  await collected.fill("0");
  await remitted.fill("0");
  await expect(form.locator('input[name="collectedCents"]')).toHaveValue("0");
  await expect(form.locator('input[name="remittedCents"]')).toHaveValue("0");
  await expect(preview).toHaveClass(/border-warning/);
  await expect(submit).toBeEnabled();

  await collected.fill("12345");
  await remitted.fill("12345");
  await expect(preview).toContainText("La remesa quedará conciliada");
  await form.getByLabel("Transportadora").fill("Transportadora U3 E2E");
  await form.getByLabel("Referencia de remesa").fill(`REM-U3-${randomUUID()}`);
  await form.getByLabel("Referencia del transportador").fill(`GUIA-U3-${randomUUID()}`);
  await expect(submit).toBeEnabled();
  expect(await db.remittanceBatch.count({ where: { createdByAdminUserId: admin.id } })).toBe(0);
  expect(
    await db.codReconciliation.findUniqueOrThrow({ where: { paymentAttemptId: codAttemptId } }),
  ).toMatchObject({ status: "PENDING_COLLECTION", collectedCents: 0n, remittedCents: 0n });

  for (const viewport of [
    { width: 375, height: 812, label: "375px" },
    { width: 1440, height: 900, label: "1440px" },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const visibleText = await page.locator("#admin-content").innerText();
    expect(visibleText).not.toMatch(/centavos|\bbps\b|puntos básicos/i);
    await expectAccessibleAndNoOverflow(page, `U3 COD ${viewport.label}`);
    await capture(page, testInfo, `admin-pagos-cod-${viewport.label}`);
  }
});

test("U3 store credit persists exact BigInt, audit and idempotency through real reversible actions", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  await authenticateAdmin(page);
  await page.goto("/admin/pagos", { waitUntil: "domcontentloaded" });
  await page.getByRole("tab", { name: "Crédito de tienda", exact: true }).click();
  const card = page.locator("#credito-tienda");
  const form = card.locator("form");
  const amount = form.getByLabel("Monto del ajuste (COP)");
  const submit = form.getByRole("button", { name: "Aplicar ajuste de saldo", exact: true });

  await form.getByLabel("Correo exacto del cliente").fill(customer.email);
  await form.getByLabel("Motivo auditable").fill(creditReason);
  await amount.fill("0");
  await expect(amount).toHaveAttribute("aria-invalid", "true");
  await expect(form.locator("#credit-amount-error")).toHaveText(
    "El monto del ajuste debe ser mayor que $ 0.",
  );
  await expect(form.locator('input[name="amountCents"]')).toHaveValue("");
  await expect(submit).toBeDisabled();
  expect(await creditAccount()).toBeNull();
  await amount.fill("1,234");
  await expect(amount).toHaveValue("0");
  await expect(form.locator('input[name="amountCents"]')).toHaveValue("");
  await expect(submit).toBeDisabled();
  await amount.fill("");
  await amount.pressSequentially("12ab34,56");
  await expect(amount).toHaveValue("1234,56");
  await expect(form.locator('input[name="amountCents"]')).toHaveValue("123456");
  await expect(submit).toBeEnabled();

  const grantOperationKey = await form.locator('input[name="operationKey"]').inputValue();
  await submit.click();
  await expect(form.getByRole("status")).toHaveText(
    "Saldo actualizado: $ 1.234,56 disponibles y $ 0 retenidos.",
  );
  await expect(form.getByLabel("Correo exacto del cliente")).toHaveValue("");
  await expect(amount).toHaveValue("");
  await expect(submit).toBeDisabled();
  expect(await form.locator('input[name="operationKey"]').inputValue()).not.toBe(grantOperationKey);

  const grantedAccount = await creditAccount();
  if (!grantedAccount) throw new Error("The real grant must create a store-credit account.");
  expect(grantedAccount).toMatchObject({ availableCents: creditAmountCents, heldCents: 0n });
  const grantEntry = await db.storeCreditEntry.findUniqueOrThrow({
    where: { operationKey: grantOperationKey },
  });
  expect(grantEntry).toMatchObject({
    type: "GRANT",
    amountCents: creditAmountCents,
    availableAfterCents: creditAmountCents,
    heldAfterCents: 0n,
    reason: creditReason,
  });
  expect(grantEntry.requestHash).toHaveLength(32);
  expect(await db.storeCreditEntry.count({ where: { operationKey: grantOperationKey } })).toBe(1);
  const grantAudit = await db.adminActionLog.findFirstOrThrow({
    where: {
      actorAdminUserId: admin.id,
      action: "STORE_CREDIT_GRANT",
      targetType: "StoreCreditAccount",
      targetId: grantedAccount.id,
    },
    orderBy: { createdAt: "desc" },
  });
  const auditText = JSON.stringify(grantAudit.metadata);
  expect(auditText).toContain(grantOperationKey);
  expect(auditText).toContain("123456");
  expect(auditText).not.toContain(customer.email);

  const replay = await new StoreCreditService(db).adjust({
    customerId: customer.id,
    type: "GRANT",
    amountCents: creditAmountCents,
    operationKey: grantOperationKey,
    reason: creditReason,
    audit: paymentAudit(),
  });
  expect(replay.availableCents).toBe(creditAmountCents.toString());
  expect(await db.storeCreditEntry.count({ where: { operationKey: grantOperationKey } })).toBe(1);

  for (const viewport of [
    { width: 375, height: 812, label: "375px" },
    { width: 1440, height: 900, label: "1440px" },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const visibleText = await page.locator("#admin-content").innerText();
    expect(visibleText).not.toMatch(/centavos|\bbps\b|puntos básicos/i);
    await expectAccessibleAndNoOverflow(page, `U3 persisted credit ${viewport.label}`);
    await capture(page, testInfo, `admin-pagos-credit-${viewport.label}`);
  }

  try {
    await form.getByLabel("Correo exacto del cliente").fill(customer.email);
    await form.getByLabel("Movimiento").selectOption("WITHDRAWAL");
    await amount.fill("1234,56");
    await form.getByLabel("Motivo auditable").fill("Retiro de limpieza real E2E U3");
    const withdrawalOperationKey = await form.locator('input[name="operationKey"]').inputValue();
    await submit.click();
    await expect(form.getByRole("status")).toHaveText(
      "Saldo actualizado: $ 0 disponibles y $ 0 retenidos.",
    );
    await expect.poll(async () => (await creditAccount())?.availableCents).toBe(0n);
    const withdrawal = await db.storeCreditEntry.findUniqueOrThrow({
      where: { operationKey: withdrawalOperationKey },
    });
    expect(withdrawal).toMatchObject({
      type: "WITHDRAWAL",
      amountCents: creditAmountCents,
      availableAfterCents: 0n,
      heldAfterCents: 0n,
    });
    expect(
      await db.adminActionLog.count({
        where: {
          actorAdminUserId: admin.id,
          action: "STORE_CREDIT_WITHDRAWAL",
          targetId: grantedAccount.id,
        },
      }),
    ).toBe(1);
  } finally {
    await restoreCreditBalance();
  }
});

test("U3 payments preserves read-only RBAC, unauthorized redirects and recent MFA", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await authenticateAdmin(page, 20, readOnlyAdmin);
  const readOnlyResponse = await page.goto(
    `/admin/pagos?estado=COD&q=${encodeURIComponent(order.orderNumber)}`,
    { waitUntil: "domcontentloaded" },
  );
  expect(readOnlyResponse?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Operación de pagos");
  await expect(page.getByLabel("Recaudado (COP)")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Conciliar remesa" })).toHaveCount(0);
  await expect(page.locator("#credit-customer")).toHaveCount(0);
  await page.getByRole("tab", { name: "Crédito de tienda", exact: true }).click();
  await expect(
    page.getByText("Tu rol permite consultar pagos, pero no ajustar saldos"),
  ).toBeVisible();

  await authenticateAdmin(page, 20, unauthorizedAdmin);
  await page.goto("/admin/pagos", { waitUntil: "domcontentloaded" });
  await expect(page).not.toHaveURL(/\/admin\/pagos(?:\?|$)/);

  await authenticateAdmin(page, 900, admin);
  await page.goto("/admin/pagos", { waitUntil: "domcontentloaded" });
  await page.getByRole("tab", { name: "Crédito de tienda", exact: true }).click();
  const form = page.locator("#credito-tienda").locator("form");
  const creditAmountInput = form.getByLabel("Monto del ajuste (COP)");
  const creditSubmit = form.getByRole("button", { name: "Aplicar ajuste de saldo", exact: true });
  await form.getByLabel("Correo exacto del cliente").fill(customer.email);
  await creditAmountInput.fill("1234,56");
  await form.getByLabel("Motivo auditable").fill("Debe exigir MFA reciente E2E U3");
  const staleOperationKey = await form.locator('input[name="operationKey"]').inputValue();
  await creditSubmit.click();
  await expect(
    page.getByText("Confirma tu autenticador antes de ejecutar esta operación financiera."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Reautenticar aquí" })).toBeVisible();
  await expect(form.locator('input[name="amountCents"]')).toHaveValue("123456");
  await expect(creditSubmit).toBeEnabled();
  expect(await db.storeCreditEntry.count({ where: { operationKey: staleOperationKey } })).toBe(0);
  expect((await creditAccount())?.availableCents ?? 0n).toBe(0n);

  await page.goto(`/admin/pagos?estado=COD&q=${encodeURIComponent(order.orderNumber)}`, {
    waitUntil: "domcontentloaded",
  });
  const staleCodOpen = page
    .locator("li")
    .filter({ hasText: order.orderNumber })
    .first()
    .getByRole("button", { name: "Conciliar remesa" });
  await expect(staleCodOpen).toBeEnabled();
  await staleCodOpen.click();
  const codForm = page
    .getByTestId("payment-drawer-cod")
    .locator(`form:has(input[name="paymentAttemptId"][value="${codAttemptId}"])`);
  const codCollected = codForm.getByLabel("Recaudado (COP)");
  const codRemitted = codForm.getByLabel("Remitido (COP)");
  const codReference = `REM-DISC-${randomUUID()}`;
  await codForm.getByLabel("Transportadora").fill("Transportadora Discrepancia U3");
  await codForm.getByLabel("Referencia de remesa").fill(codReference);
  await codForm.getByLabel("Referencia del transportador").fill(`GUIA-DISC-${randomUUID()}`);
  await codCollected.fill("10000");
  await codRemitted.fill("9000");
  await codForm.getByRole("button", { name: "Registrar y conciliar remesa", exact: true }).click();
  await expect(
    codForm.getByText("Confirma tu autenticador antes de ejecutar esta operación financiera."),
  ).toBeVisible();
  await expect(codForm.locator('input[name="collectedCents"]')).toHaveValue("1000000");
  await expect(codForm.locator('input[name="remittedCents"]')).toHaveValue("900000");
  await expect(
    codForm.getByRole("region", { name: "Diferencia de conciliación en vivo" }),
  ).toContainText("$ 1.000");

  await authenticateAdmin(page, 20, admin);
  await page.goto(`/admin/pagos?estado=COD&q=${encodeURIComponent(order.orderNumber)}`, {
    waitUntil: "domcontentloaded",
  });
  const freshCodOpen = page
    .locator("li")
    .filter({ hasText: order.orderNumber })
    .first()
    .getByRole("button", { name: "Conciliar remesa" });
  await expect(freshCodOpen).toBeEnabled();
  await freshCodOpen.click();
  const freshCodForm = page
    .getByTestId("payment-drawer-cod")
    .locator(`form:has(input[name="paymentAttemptId"][value="${codAttemptId}"])`);
  await freshCodForm.getByLabel("Transportadora").fill("Transportadora Discrepancia U3");
  await freshCodForm.getByLabel("Referencia de remesa").fill(codReference);
  await freshCodForm.getByLabel("Referencia del transportador").fill(`GUIA-DISC-${randomUUID()}`);
  await freshCodForm.getByLabel("Recaudado (COP)").fill("10000");
  await freshCodForm.getByLabel("Remitido (COP)").fill("9000");
  await freshCodForm
    .getByRole("button", { name: "Registrar y conciliar remesa", exact: true })
    .click();
  await expect(
    freshCodForm.getByText(
      "Remesa registrada con discrepancia; no se acreditó el intento inconsistente.",
      { exact: true },
    ),
  ).toBeVisible();
  expect(
    await db.codReconciliation.findUniqueOrThrow({ where: { paymentAttemptId: codAttemptId } }),
  ).toMatchObject({
    status: "DISCREPANCY",
    collectedCents: 1000000n,
    remittedCents: 900000n,
  });
  expect(
    await db.remittanceBatch.findUniqueOrThrow({ where: { reference: codReference } }),
  ).toMatchObject({ status: "DISCREPANCY" });
  expect(await db.paymentTransaction.count({ where: { attemptId: codAttemptId } })).toBe(0);
  expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).paymentStatus).toBe(
    "UNPAID",
  );
});
