import { createHash, randomBytes, randomUUID } from "node:crypto";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { createTimeoutToken } from "../packages/core/dist/index.js";
import {
  B2bService,
  CatalogService,
  type CheckoutDefaults,
  CrmService,
  NewsletterService,
  createDatabaseClient,
} from "../packages/db/dist/index.js";
import {
  createSupabaseFixtureSession,
  encodeSupabaseFixtureCookie,
} from "../scripts/lib/supabase-auth-fixture.mjs";

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54422/postgres";
const runSuffix = randomUUID().slice(0, 8).toLowerCase();

let db: ReturnType<typeof createDatabaseClient>;
let adminProfile: { id: string; authUserId: string; email: string };
let seededProduct: { id: string; slug: string; name: string; variantId: string; sku: string };
let seededOrderId: string;
let seededContactId: string;
let seededOpportunityId: string;

async function authenticateAdmin(
  page: Page,
  profile: { authUserId: string; email: string },
  options: { mfaAgeSeconds?: number } = {},
) {
  const secret = process.env.SESSION_TIMEOUT_SECRET;
  if (!secret) throw new Error("SESSION_TIMEOUT_SECRET is required for E2E.");
  await page.context().clearCookies();
  const session = createSupabaseFixtureSession({
    subject: profile.authUserId,
    email: profile.email,
    factorId: randomUUID(),
    aal: "aal2",
    hasVerifiedFactor: true,
    mfaAgeSeconds: options.mfaAgeSeconds ?? 20,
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
      url: "http://127.0.0.1:4110/",
      httpOnly: true,
      sameSite: "Strict",
    },
    {
      name: "admin_activity",
      value: activity,
      url: "http://127.0.0.1:4110/",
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

test.beforeAll(async () => {
  db = createDatabaseClient({ databaseUrl, maxConnections: 4 });
  const createdAdmin = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `p5-e2e-admin-${runSuffix}@example.test`,
      displayName: "Admin P5 E2E",
      role: "SUPERADMIN",
      status: "ACTIVE",
    },
  });
  adminProfile = {
    id: createdAdmin.id,
    authUserId: createdAdmin.authUserId,
    email: createdAdmin.email,
  };

  const audit = {
    actorAdminUserId: adminProfile.id,
    ipHash: randomBytes(32),
    userAgentHash: randomBytes(32),
    requestId: randomUUID(),
  };

  // Seed non-serialized product for CompactStockEditor + Catalogo detail E2E
  const catalogService = new CatalogService(db);
  const refs = await catalogService.getReferences();
  const brand = refs.brands[0]!;
  const category = refs.categories[0]!;
  const taxGroup = refs.taxGroups[0]!;
  const createdProduct = await catalogService.createProduct(
    {
      slug: `p5-producto-${runSuffix}`,
      name: `Producto P5 ${runSuffix}`,
      brandId: brand.id,
      categoryId: category.id,
      taxGroupId: taxGroup.id,
      status: "ACTIVE",
      authenticity: "ORIGINAL",
      retractPolicy: "STANDARD",
      warrantyMonths: 12,
      trackSerial: false,
      variant: {
        sku: `P5-SKU-${runSuffix.toUpperCase()}`,
        priceCents: "18900000",
        costCents: "11000000",
        weightGrams: 450,
        lengthMillimeters: 200,
        widthMillimeters: 150,
        heightMillimeters: 60,
        isDefault: true,
        status: "ACTIVE",
      },
    },
    audit,
  );
  const productDetail = await catalogService.getAdminProduct(createdProduct.id, {
    includeCosts: true,
  });
  const defaultVariant = productDetail!.variants[0]!;
  seededProduct = {
    id: createdProduct.id,
    slug: createdProduct.slug,
    name: productDetail!.name,
    variantId: defaultVariant.id,
    sku: defaultVariant.sku,
  };

  // Ensure a MAIN location exists
  let mainLocation = await db.stockLocation.findFirst({
    where: { type: "LOCAL_MAIN", deletedAt: null },
  });
  if (!mainLocation) {
    mainLocation = await db.stockLocation.create({
      data: {
        code: `MAIN-P5-${runSuffix.toUpperCase()}`,
        name: "Bodega Principal P5",
        type: "LOCAL_MAIN",
      },
    });
  }
  await catalogService.adjustVariantStock(
    {
      productId: seededProduct.id,
      variantId: seededProduct.variantId,
      locationId: mainLocation.id,
      onHand: 8,
      safetyStock: 2,
      note: "Semilla inicial E2E P5",
    },
    { ...audit, requestId: randomUUID() },
  );

  // Seed CRM contact + Order + B2B opportunity + Newsletter subscriber for list/detail checks
  const buyer = await db.customer.create({
    data: {
      authUserId: randomUUID(),
      email: `p5-buyer-${runSuffix}@example.test`,
      givenName: "Camila",
      familyName: "Rojas",
      phoneE164: "+573001112233",
      status: "ACTIVE",
    },
  });

  const order = await db.order.create({
    data: {
      orderNumber: `MNT-2026-P5${runSuffix.slice(0, 4).toUpperCase()}`,
      customerId: buyer.id,
      orderStatus: "CONFIRMED",
      paymentStatus: "PAID",
      fulfillmentStatus: "UNFULFILLED",
      fulfillmentMethod: "HOME_DELIVERY",
      taxRegime: "NO_RESPONSABLE_IVA",
      emailSnapshot: buyer.email,
      recipientNameSnapshot: "Camila Rojas",
      phoneE164Snapshot: "+573001112233",
      buyerDocumentTypeSnapshot: "13",
      buyerDocumentNumberSnapshot: "1020304050",
      buyerTaxRegimeSnapshot: "NO_RESPONSABLE_IVA",
      departmentCode: "11",
      departmentNameSnapshot: "Bogotá, D.C.",
      municipalityCode: "11001",
      municipalityNameSnapshot: "Bogotá, D.C.",
      addressLine1Snapshot: "Calle 80 # 12-34",
      subtotalCents: 18_900_000n,
      discountCents: 0n,
      taxCents: 0n,
      shippingCents: 1_500_000n,
      totalCents: 20_400_000n,
      confirmedAt: new Date(),
      items: {
        create: {
          variantId: seededProduct.variantId,
          titleSnapshot: seededProduct.name,
          productSlugSnapshot: seededProduct.slug,
          skuSnapshot: seededProduct.sku,
          quantity: 1,
          unitPriceCents: 18_900_000n,
          discountCents: 0n,
          taxCents: 0n,
          lineTotalCents: 18_900_000n,
          unitCostWacCents: 11_000_000n,
        },
      },
    },
  });
  seededOrderId = order.id;

  const crmService = new CrmService(db);
  const contact = await crmService.createContact(
    {
      givenName: "Camila",
      familyName: "Rojas",
      email: `p5-crm-${runSuffix}@example.test`,
      phoneE164: "+573009998877",
      source: "admin-manual",
    },
    audit,
  );
  seededContactId = contact.id;

  const sessionSecret = process.env.SESSION_TIMEOUT_SECRET ?? randomBytes(32).toString("base64");
  const nlService = new NewsletterService(db, {
    hmacSecret: Buffer.from(sessionSecret, "base64").toString("base64"),
  });
  await nlService.subscribe({
    email: `p5-news-${runSuffix}@example.test`,
    givenName: "Suscriptor P5",
    source: "footer",
    consentAccepted: true,
    ipHash: randomBytes(32),
    userAgentHash: randomBytes(32),
  });

  const checkoutDefaults: CheckoutDefaults = {
    taxRegime: "NO_RESPONSABLE_IVA",
    currency: "COP",
    timeZone: "America/Bogota",
    orderNumberPrefix: "MNT",
    orderNumberPadding: 4,
    uvtValueCents: 5_237_400n,
    uvtYear: 2026,
    standardShippingCents: 1_500_000n,
    deliveryPromiseDays: 3,
    reservationMinutes: 30,
    clickAndCollectEnabled: true,
  };
  const b2bService = new B2bService(db, checkoutDefaults);
  const lead = await b2bService.captureOpportunity({
    legalName: `Empresa P5 ${runSuffix} SAS`,
    taxId: "900123456-7",
    givenName: "Camila",
    familyName: "Rojas",
    email: `p5-b2b-${runSuffix}@example.test`,
    phoneE164: "+573007776655",
    requirements: "Requerimiento de hardware empresarial para prueba P5.",
    privacyPolicyVersion: "2026-01",
    acceptanceProofHash: randomBytes(32),
    acceptanceIpHash: randomBytes(32),
    acceptanceUserAgentHash: randomBytes(32),
    idempotency: {
      keyHash: createHash("sha256").update(`p5-b2b-key-${runSuffix}`).digest(),
      subjectHash: createHash("sha256").update(`p5-b2b-sub-${runSuffix}`).digest(),
      requestHash: createHash("sha256").update(`p5-b2b-req-${runSuffix}`).digest(),
      expiresAt: new Date(Date.now() + 86_400_000),
    },
  });
  seededOpportunityId = lead.opportunityId;
});

test.afterAll(async () => {
  if (!db) return;
  await db.$disconnect();
});

test("P5 AdminDataTable sorts on desktop and converts to accessible mobile cards at 375 px", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await authenticateAdmin(page, adminProfile);

  const tableRoutes = [
    "/admin/catalogo",
    "/admin/inventario",
    "/admin/pedidos",
    "/admin/newsletter",
    "/admin/finanzas",
  ];
  for (const route of tableRoutes) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(route, { waitUntil: "domcontentloaded" });
    await expect(page.locator("h1").first()).toBeVisible();
    await expectAccessibleAndNoOverflow(page, `Desktop ${route}`);

    // Verify sortable column toggles aria-sort on desktop
    const sortBtn = page.locator("th[aria-sort='none'] button").first();
    if ((await sortBtn.count()) > 0) {
      await sortBtn.click();
      const sortedAscBtn = page.locator("th[aria-sort='ascending'] button").first();
      await expect(sortedAscBtn).toBeVisible();
      await sortedAscBtn.click();
      await expect(page.locator("th[aria-sort='descending']")).toHaveCount(1);
    }

    // Mobile: desktop table hidden, card stack visible with zero overflow
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(page.locator("table:visible")).toHaveCount(0);
    await expectAccessibleAndNoOverflow(page, `Mobile ${route}`);
  }
});

test("P5 Dedicated detail views, StorefrontVisibilityChip, AdminTabs, and CompactStockEditor persistence", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await authenticateAdmin(page, adminProfile);

  const detailRoutes = [
    `/admin/catalogo/${seededProduct.id}`,
    `/admin/pedidos/${seededOrderId}`,
    `/admin/crm/${seededContactId}`,
    `/admin/b2b/${seededOpportunityId}`,
  ];
  for (const route of detailRoutes) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(route, { waitUntil: "domcontentloaded" });
    await expect(page.locator("h1").first()).toBeVisible();
    await expectAccessibleAndNoOverflow(page, `Desktop detail ${route}`);

    await page.setViewportSize({ width: 375, height: 812 });
    await expectAccessibleAndNoOverflow(page, `Mobile detail ${route}`);
  }

  // Test StorefrontVisibilityChip, section tabs, keyboard navigation and stock persistence.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/admin/catalogo/${seededProduct.id}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Visible en tienda").first()).toBeVisible();
  await page.getByRole("tab", { name: /^Variantes/ }).click();

  const stockForm = page.locator("form").filter({
    has: page.getByRole("button", { name: "Guardar stock", exact: true }),
  });
  await stockForm.getByLabel("Físico").fill("14");
  await stockForm.getByLabel("Colchón").fill("3");
  await stockForm.getByLabel("Motivo (opcional)").fill("Ajuste E2E P5");
  await stockForm.getByRole("button", { name: "Guardar stock", exact: true }).click();
  await expect(
    page.getByText("Inventario actualizado: 11 disponibles (14 físicos, colchón 3)."),
  ).toBeVisible();

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("tab", { name: /^Variantes/ }).click();
  await expect(stockForm.getByLabel("Físico")).toHaveValue("14");
  await expect(stockForm.getByLabel("Colchón")).toHaveValue("3");

  const generalTab = page.getByRole("tab", { name: "General", exact: true });
  await generalTab.click();
  await generalTab.focus();
  await generalTab.press("ArrowRight");
  const variantsTab = page.getByRole("tab", { name: /^Variantes/ });
  await expect(variantsTab).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText(seededProduct.sku).first()).toBeVisible();
  await variantsTab.press("End");
  const summaryTab = page.getByRole("tab", { name: /Resumen de variantes/i });
  await expect(summaryTab).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByRole("table", {
      name: "Variantes del producto con precio, estado y stock disponible",
    }),
  ).toBeVisible();
});

test("P5 AdminMfaReauth preserves unsaved input via inline modal and AdminConfirmDialog supports Escape/focus restore", async ({
  page,
}) => {
  test.setTimeout(90_000);
  // Start with stale MFA (700s > 600s)
  await authenticateAdmin(page, adminProfile, { mfaAgeSeconds: 700 });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/admin/catalogo/${seededProduct.id}`, { waitUntil: "domcontentloaded" });

  // Edit product SEO title without losing typed state
  const productForm = page.locator("form").filter({
    has: page.getByRole("button", { name: "Guardar producto", exact: true }),
  });
  const updatedSeoTitle = `SEO P5 Preserved ${runSuffix}`;
  await productForm.getByLabel("Título SEO", { exact: true }).fill(updatedSeoTitle);
  await productForm.getByRole("button", { name: "Guardar producto", exact: true }).click();

  await expect(
    page.getByText("Confirma tu autenticador antes de guardar este cambio."),
  ).toBeVisible();
  await expect(productForm.getByLabel("Título SEO", { exact: true })).toHaveValue(updatedSeoTitle);

  // Open inline modal from the FormMessage CTA without navigating away
  await page.getByRole("button", { name: /Reautenticar aquí/i }).click();
  const dialog = page.getByRole("dialog", { name: /Reautenticación TOTP requerida/i });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Código TOTP de 6 dígitos").fill("123456");
  await dialog.getByRole("button", { name: "Confirmar y continuar" }).click();
  await expect(dialog).toBeHidden();

  // Unsaved SEO title is still in place after step-up!
  await expect(productForm.getByLabel("Título SEO", { exact: true })).toHaveValue(updatedSeoTitle);
  await productForm.getByRole("button", { name: "Guardar producto", exact: true }).click();
  await expect(
    page.getByText("Producto actualizado y cambio registrado en auditoría."),
  ).toBeVisible();

  // Verify AdminConfirmDialog keyboard Escape + focus restore on /admin/seguridad
  await page.goto("/admin/seguridad", { waitUntil: "domcontentloaded" });
  const revokeTrigger = page.getByRole("button", { name: "Cerrar todas las sesiones" });
  await revokeTrigger.click();
  const alertDialog = page.getByRole("alertdialog", { name: /Cerrar todas las sesiones activas/i });
  await expect(alertDialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(alertDialog).toBeHidden();
  await expect(revokeTrigger).toBeFocused();
});

test("Bloque A exclusive 9-module accordion, Dashboard Insights and /admin/categorias CRUD", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await authenticateAdmin(page, adminProfile);
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.goto("/admin", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Dashboard");
  await expect(page.getByText("Insights del periodo")).toBeVisible();
  await expectAccessibleAndNoOverflow(page, "Desktop /admin Dashboard");

  const desktopNav = page.getByRole("navigation", { name: "Navegación administrativa" });
  await expect(desktopNav.getByRole("link", { name: "Dashboard" })).toBeVisible();
  await expect(desktopNav.getByRole("link", { name: "Bandeja de hoy" })).toBeVisible();
  await expect(desktopNav.getByRole("link", { name: "Notificaciones" })).toBeVisible();

  const promocionesBtn = desktopNav.getByTestId("admin-nav-group-promociones");
  const servicioBtn = desktopNav.getByTestId("admin-nav-group-servicio");
  const catalogoBtn = desktopNav.getByTestId("admin-nav-group-catalogo");

  await expect(promocionesBtn).toHaveAttribute("aria-expanded", "false");
  await promocionesBtn.click();
  await expect(promocionesBtn).toHaveAttribute("aria-expanded", "true");
  await expect(desktopNav.getByRole("link", { name: "Cupones" })).toBeVisible();

  await servicioBtn.click();
  await expect(servicioBtn).toHaveAttribute("aria-expanded", "true");
  await expect(promocionesBtn).toHaveAttribute("aria-expanded", "false");
  await expect(desktopNav.getByRole("link", { name: "Soporte y PQR" })).toBeVisible();
  await expect(desktopNav.getByRole("link", { name: "Retractos y cambios" })).toBeVisible();
  await expect(desktopNav.getByRole("link", { name: "Garantías por serial" })).toBeVisible();

  await catalogoBtn.click();
  await expect(catalogoBtn).toHaveAttribute("aria-expanded", "true");
  await expect(servicioBtn).toHaveAttribute("aria-expanded", "false");
  await desktopNav.getByRole("link", { name: "Categorías y marcas" }).click();
  await expect(page).toHaveURL(/\/admin\/categorias$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Categorías y marcas");
  await expectAccessibleAndNoOverflow(page, "Desktop /admin/categorias");

  const categoryName = `Periféricos E2E ${runSuffix}`;
  const categorySlug = `perifericos-e2e-${runSuffix}`;
  await page.getByTestId("taxonomy-new-category-open").click();
  const categoryDrawer = page.getByTestId("taxonomy-create-category-drawer");
  const categoryForm = categoryDrawer.locator("form").filter({
    has: page.getByRole("button", { name: "Crear categoría" }),
  });
  await categoryForm.getByLabel("Nombre de la categoría").fill(categoryName);
  await expect(categoryForm.getByLabel("Slug URL")).toHaveValue(categorySlug);
  await categoryForm.getByRole("button", { name: "Crear categoría" }).click();
  await expect(
    categoryDrawer.getByText(`Categoría «${categoryName}» creada correctamente.`),
  ).toBeVisible();
  await categoryDrawer.getByRole("button", { name: "Cerrar creación de categoría" }).click();

  await page.reload({ waitUntil: "domcontentloaded" });
  const createdCategoryItem = page.getByTestId(`taxonomy-category-row-${categorySlug}`);
  await expect(createdCategoryItem).toBeVisible();
  await createdCategoryItem.getByRole("button", { name: "Archivar" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Confirmar archivo" }).click();
  await expect(createdCategoryItem).toHaveCount(0);

  await page.getByRole("tab", { name: /^Marcas/ }).click();
  const brandName = `Marca E2E ${runSuffix}`;
  const brandSlug = `marca-e2e-${runSuffix}`;
  await page.getByTestId("taxonomy-new-brand-open").click();
  const brandDrawer = page.getByTestId("taxonomy-create-brand-drawer");
  const brandForm = brandDrawer.locator("form").filter({
    has: page.getByRole("button", { name: "Crear marca" }),
  });
  await brandForm.getByLabel("Nombre de la marca").fill(brandName);
  await expect(brandForm.getByLabel("Slug URL")).toHaveValue(brandSlug);
  await brandForm.getByRole("button", { name: "Crear marca" }).click();
  await expect(brandDrawer.getByText(`Marca «${brandName}» creada correctamente.`)).toBeVisible();
  await brandDrawer.getByRole("button", { name: "Cerrar creación de marca" }).click();

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("tab", { name: /^Marcas/ }).click();
  const createdBrandItem = page.getByTestId(`taxonomy-brand-row-${brandSlug}`);
  await expect(createdBrandItem).toBeVisible();
  await createdBrandItem.getByRole("button", { name: "Archivar" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Confirmar archivo" }).click();
  await expect(createdBrandItem).toHaveCount(0);

  await page.setViewportSize({ width: 375, height: 812 });
  await expectAccessibleAndNoOverflow(page, "Mobile /admin/categorias");
});

test("Obsidian Floating Studio: collapsible sidebar, /admin/pedidos SlideOver and /admin/catalogo cards/list toggle", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await authenticateAdmin(page, adminProfile);
  await page.setViewportSize({ width: 1440, height: 900 });

  // 1. Collapsible Obsidian sidebar persists across reload (256px <-> 76px)
  await page.goto("/admin", { waitUntil: "domcontentloaded" });
  const sidebar = page.getByTestId("admin-desktop-sidebar");
  await expect(sidebar).toHaveAttribute("data-collapsed", "false");
  await page.getByTestId("admin-sidebar-collapse-toggle").click();
  await expect(sidebar).toHaveAttribute("data-collapsed", "true");
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("admin-desktop-sidebar")).toHaveAttribute("data-collapsed", "true");
  await expectAccessibleAndNoOverflow(page, "Desktop /admin collapsed sidebar");
  await page.getByTestId("admin-sidebar-collapse-toggle").click();
  await expect(page.getByTestId("admin-desktop-sidebar")).toHaveAttribute(
    "data-collapsed",
    "false",
  );
  await page.setViewportSize({ width: 375, height: 812 });
  await expectAccessibleAndNoOverflow(page, "Mobile /admin Dashboard");

  // 2. /admin/hoy Bento accessible at 1440px & 375px
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/hoy", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Bandeja de hoy");
  await expectAccessibleAndNoOverflow(page, "Desktop /admin/hoy");
  await page.setViewportSize({ width: 375, height: 812 });
  await expectAccessibleAndNoOverflow(page, "Mobile /admin/hoy");

  // 3. /admin/pedidos interactive SlideOver quick view without losing table URL
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/pedidos", { waitUntil: "domcontentloaded" });
  const quickViewBtn = page.getByTestId(`order-quick-view-${seededOrderId}`);
  await expect(quickViewBtn).toBeVisible();
  await quickViewBtn.click();
  const drawer = page.getByTestId("order-quick-view-drawer");
  await expect(drawer).toBeVisible();
  await expect(drawer).toContainText(seededProduct.name);
  await expectAccessibleAndNoOverflow(page, "Desktop /admin/pedidos SlideOver");
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(page).toHaveURL(/\/admin\/pedidos$/);

  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByTestId(`order-quick-view-mobile-${seededOrderId}`).click();
  await expect(drawer).toBeVisible();
  await expectAccessibleAndNoOverflow(page, "Mobile /admin/pedidos SlideOver");
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await page.setViewportSize({ width: 1440, height: 900 });

  // 4. /admin/catalogo Lista <-> Tarjetas toggle with visual stock health bars
  await page.goto("/admin/catalogo", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("catalog-view-list")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("catalog-view-grid").click();
  await expect(page.getByTestId("catalog-view-grid")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("catalog-cards-grid")).toBeVisible();
  await expectAccessibleAndNoOverflow(page, "Desktop /admin/catalogo grid view");
  await page.setViewportSize({ width: 375, height: 812 });
  await expectAccessibleAndNoOverflow(page, "Mobile /admin/catalogo grid view");
  await page.getByTestId("catalog-view-list").click();
  await expect(page.getByTestId("catalog-view-list")).toHaveAttribute("aria-pressed", "true");
});
