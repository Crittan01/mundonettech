import AxeBuilder from "@axe-core/playwright";
import { randomBytes, randomUUID } from "node:crypto";

import { expect, test, type Page, type TestInfo } from "@playwright/test";

import { storeConfig } from "../config/dist/store.config.js";
import { CmsService } from "../packages/cms/dist/index.js";
import { createTimeoutToken } from "../packages/core/dist/index.js";
import { createDatabaseClient, UrlRedirectService } from "../packages/db/dist/index.js";
import {
  createSupabaseFixtureSession,
  encodeSupabaseFixtureCookie,
} from "../scripts/lib/supabase-auth-fixture.mjs";

declare global {
  interface Window {
    __u4CspViolations?: string[];
  }
}

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54422/postgres";

let db: ReturnType<typeof createDatabaseClient>;
let adminProfile: { id: string; authUserId: string; email: string };
let fixturePageId: string;
let fixtureBlockId: string;
const pageIds = new Set<string>();
const redirectIds = new Set<string>();

function audit() {
  return {
    actorAdminUserId: adminProfile.id,
    requestId: randomUUID(),
    ipHash: Uint8Array.from(randomBytes(32)),
    userAgentHash: null,
  };
}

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

async function attachCspCollector(page: Page) {
  const consoleCspErrors: string[] = [];
  await page.addInitScript(() => {
    window.__u4CspViolations = [];
    window.addEventListener("securitypolicyviolation", (event) => {
      window.__u4CspViolations?.push(
        `${event.violatedDirective}:${event.blockedURI}:${event.sourceFile}:${event.lineNumber}:${event.columnNumber}`,
      );
    });
  });
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      /Content Security Policy|Refused to|violates.*directive/i.test(message.text())
    ) {
      consoleCspErrors.push(message.text());
    }
  });
  return {
    async assertZeroCspViolations(label: string) {
      const violations = await page.evaluate(() => window.__u4CspViolations ?? []);
      expect(violations, `${label} securitypolicyviolation events`).toEqual([]);
      expect(consoleCspErrors, `${label} CSP console errors`).toEqual([]);
    },
  };
}

async function expectAccessibleAndNoOverflow(page: Page, label: string, iframes = true) {
  const report = await new AxeBuilder({ page })
    .setLegacyMode(!iframes)
    .options({ iframes })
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

async function expectEmailPreviewAccessible(page: Page, label: string) {
  const html = await page
    .locator('iframe[title="Vista previa HTML de la plantilla"]')
    .getAttribute("srcdoc");
  if (!html) throw new Error("Email preview srcdoc is required for the accessibility audit.");
  const preview = await page.context().newPage();
  try {
    const viewport = page.viewportSize();
    if (viewport) await preview.setViewportSize(viewport);
    const documentHtml = /^\s*<!doctype\s+html/i.test(html)
      ? html
      : `<!doctype html><html lang="es-CO"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Vista previa de la plantilla</title></head><body>${html}</body></html>`;
    await preview.setContent(documentHtml, { waitUntil: "domcontentloaded" });
    const report = await new AxeBuilder({ page: preview })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(report.violations, `${label} email preview axe violations`).toEqual([]);
    const overflow = await preview.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(
      overflow.scrollWidth,
      `${label} email preview horizontal overflow (${overflow.scrollWidth} > ${overflow.clientWidth})`,
    ).toBeLessThanOrEqual(overflow.clientWidth);
  } finally {
    await preview.close();
  }
}

async function capture(page: Page, testInfo: TestInfo, name: string) {
  const path = testInfo.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: true });
  await testInfo.attach(name, { path, contentType: "image/png" });
}

function setCursor(locator: ReturnType<Page["locator"]>, marker: string, after = true) {
  return locator.evaluate(
    (element: HTMLTextAreaElement | HTMLInputElement, args) => {
      const index = element.value.indexOf(args.marker);
      if (index < 0) throw new Error(`Marker not found: ${args.marker}`);
      const cursor = args.after ? index + args.marker.length : index;
      element.focus();
      element.setSelectionRange(cursor, cursor);
    },
    { marker, after },
  );
}

test.beforeAll(async () => {
  db = createDatabaseClient({ databaseUrl, maxConnections: 4 });
  adminProfile = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `u4-cms-${randomUUID()}@example.test`,
      displayName: "Admin CMS U4",
      role: "SUPERADMIN",
      status: "ACTIVE",
    },
  });
  const page = await db.cmsPage.create({
    data: {
      slug: `u4-fixture-${randomUUID()}`,
      title: "Página editorial U4",
      status: "DRAFT",
    },
  });
  fixturePageId = page.id;
  pageIds.add(page.id);
  const block = await db.cmsSectionBlock.create({
    data: {
      pageId: page.id,
      blockType: "HERO",
      position: 0,
      isVisible: true,
    },
  });
  fixtureBlockId = block.id;
  await db.cmsBlockVersion.create({
    data: {
      blockId: block.id,
      version: 1,
      content: { heading: "Contenido de {{store.name}}" },
      contentHash: Uint8Array.from(randomBytes(32)),
      status: "DRAFT",
      createdByAdminUserId: adminProfile.id,
    },
  });
});

test.afterAll(async () => {
  if (db && adminProfile) {
    await db.emailTemplateOverride
      .deleteMany({ where: { createdByAdminUserId: adminProfile.id, status: "DRAFT" } })
      .catch(() => undefined);
    const redirects = new UrlRedirectService(db);
    for (const id of redirectIds) {
      await redirects.archive(id, audit()).catch(() => undefined);
    }
    const cms = new CmsService(db);
    for (const id of pageIds) {
      await cms.archivePage(id, audit()).catch(() => undefined);
    }
    await db.adminUser
      .update({
        where: { id: adminProfile.id },
        data: { status: "SUSPENDED", deletedAt: new Date() },
      })
      .catch(() => undefined);
  }
  if (db) await db.$disconnect();
});

test("U4 CMS inserts tokens and blocks at the cursor, validates inline and persists immutable versions", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const csp = await attachCspCollector(page);
  await authenticateAdmin(page);
  const slug = `u4-editor-${randomUUID()}`;
  await page.goto("/admin/paginas/nuevo", { waitUntil: "domcontentloaded" });

  const slugInput = page.locator("#cms-page-new-slug");
  await slugInput.fill("Slug Inválido");
  await page.locator("#cms-page-new-title").fill("Página con inserción asistida U4");
  await page.getByRole("button", { name: "Crear página", exact: true }).click();
  await expect(slugInput).toHaveAttribute("aria-invalid", "true");
  await expect(slugInput).toBeFocused();
  await expect(page.locator("#cms-page-new-slug-error")).toContainText("Usa minúsculas");
  expect(await db.cmsPage.count({ where: { slug } })).toBe(0);
  await slugInput.fill(slug);

  const form = page.locator("form").filter({ has: page.locator("#initial-block-content") });
  const editor = page.locator("#initial-block-content");
  await editor.fill(
    JSON.stringify({ heading: "Tecnología para ", subheading: "Contenido conservado. " }, null, 2),
  );
  const assistant = form.locator("details").filter({ hasText: "Insertar tokens y bloques" });
  await assistant.locator("summary").click();
  await setCursor(editor, "Tecnología para ");
  await assistant
    .getByRole("button", { name: "Insertar Nombre de la tienda", exact: true })
    .click();
  await expect(editor).toHaveValue(/Tecnología para \{\{store\.name\}\}/);
  await expect(editor).toHaveValue(/Contenido conservado/);
  await expect(form.getByRole("region", { name: "Vista previa del bloque" })).toContainText(
    storeConfig.name,
  );

  await setCursor(editor, "Contenido conservado. ");
  await assistant
    .getByRole("button", { name: "Insertar bloque Bloque de garantía", exact: true })
    .click();
  await expect(editor).toHaveValue(/Contenido conservado\. Garantía: \{\{garantia\}\}/);
  await page.getByRole("button", { name: "Crear página", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/paginas\/[0-9a-f-]+\?created=1$/);

  const created = await db.cmsPage.findFirstOrThrow({
    where: { slug },
    include: { blocks: { include: { versions: true } } },
  });
  pageIds.add(created.id);
  expect(created.blocks).toHaveLength(1);
  expect(created.blocks[0]!.versions).toHaveLength(1);
  expect(created.blocks[0]!.versions[0]!.content).toMatchObject({
    heading: "Tecnología para {{store.name}}",
    subheading: "Contenido conservado. Garantía: {{garantia}}",
  });

  const seoTitle = page.locator(`#cms-page-${created.id}-seo-title`);
  await seoTitle.fill("Borrador conservado entre Tabs U4");
  const blocksTab = page.getByRole("tab", { name: /^Bloques y versiones/ });
  const pageTab = page.getByRole("tab", { name: "Página y publicación", exact: true });
  await blocksTab.click();
  await expect(blocksTab).toHaveAttribute("aria-selected", "true");
  await pageTab.click();
  await expect(seoTitle).toHaveValue("Borrador conservado entre Tabs U4");

  await blocksTab.click();
  await page.getByTestId(`cms-block-edit-${created.blocks[0]!.id}`).click();
  const blockDrawer = page.getByTestId("cms-block-editor-drawer");
  const versionEditor = blockDrawer.locator(`#version-${created.blocks[0]!.id}-content`);
  await versionEditor.fill(
    JSON.stringify(
      { heading: "Nueva versión de {{store.name}}", subheading: "Historial conservado." },
      null,
      2,
    ),
  );
  await blockDrawer.getByRole("button", { name: /^Crear nueva versión/ }).click();
  await expect(
    blockDrawer.getByText("Versión 2 creada en borrador.", { exact: true }),
  ).toBeVisible();
  await expect
    .poll(async () => db.cmsBlockVersion.count({ where: { blockId: created.blocks[0]!.id } }))
    .toBe(2);
  await csp.assertZeroCspViolations("/admin/paginas/*");
});

test("U4 redirects reject unsafe paths and cycles, preview active chains and persist through the real action", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const csp = await attachCspCollector(page);
  await authenticateAdmin(page);
  const suffix = randomUUID();
  const middle = `/u4-middle-${suffix}`;
  const destination = `/u4-destination-${suffix}`;
  const source = `/u4-source-${suffix}`;
  const seed = await new UrlRedirectService(db).create(
    { fromPath: middle, toPath: destination, statusCode: 308, active: true },
    audit(),
  );
  redirectIds.add(seed.id);

  await page.goto("/admin/redirecciones", { waitUntil: "domcontentloaded" });
  await page.getByTestId("redirect-create-open").click();
  const createDrawer = page.getByTestId("redirect-create-drawer");
  const from = createDrawer.locator("#redirect-new-from");
  const to = createDrawer.locator("#redirect-new-to");
  const create = createDrawer.getByRole("button", { name: "Crear redirección", exact: true });

  await from.fill("https://example.test/externa");
  await to.fill(destination);
  await create.click();
  await expect(from).toHaveAttribute("aria-invalid", "true");
  await expect(from).toBeFocused();
  await expect(page.locator("#redirect-new-from-error")).toContainText("ruta relativa");
  expect(await db.urlRedirect.count({ where: { fromPath: "https://example.test/externa" } })).toBe(
    0,
  );

  await from.fill("/legal");
  await expect(page.locator("#redirect-new-from-error")).toContainText("reservada");
  await from.fill(source);
  await to.fill(source);
  await expect(page.locator("#redirect-new-to-error")).toContainText("bucle directo");
  expect(await db.urlRedirect.count({ where: { fromPath: source } })).toBe(0);

  await to.fill(middle);
  const preview = page.getByRole("region", { name: "Vista previa de la redirección" });
  await expect(preview).toContainText(`${source} → ${middle} → ${destination}`);
  await expect(preview).toContainText(`2 saltos hasta ${destination}`);
  await create.click();
  await expect(
    page.getByText(`Redirección ${source} creada y auditada.`, { exact: true }),
  ).toBeVisible();
  const created = await db.urlRedirect.findFirstOrThrow({
    where: { fromPath: source, deletedAt: null },
  });
  redirectIds.add(created.id);
  expect(created.toPath).toBe(middle);
  await expect(from).toHaveValue("");

  await from.fill(destination);
  await to.fill(source);
  await expect(page.locator("#redirect-new-to-error")).toContainText("cierra un bucle");
  await create.click();
  expect(await db.urlRedirect.count({ where: { fromPath: destination } })).toBe(0);

  await from.fill("/anterior/../admin");
  await expect(page.locator("#redirect-new-from-error")).toContainText("traversal");
  await csp.assertZeroCspViolations("/admin/redirecciones");
});

test("U4 email derives allowed variables, previews safely and persists a draft without changing the active template", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const csp = await attachCspCollector(page);
  await authenticateAdmin(page);
  await page.goto("/admin/comunicaciones", { waitUntil: "domcontentloaded" });
  const subject = page.locator("#email-template-subject");
  const html = page.locator("#email-template-html");
  const text = page.locator("#email-template-text");
  const originalHtml = await html.inputValue();
  const save = page.getByRole("button", { name: "Guardar nueva versión", exact: true });

  await subject.fill("Hola {{customerFirstName}}");
  await save.click();
  await expect(page.locator("#email-template-variables-error")).toContainText("customerFirstName");
  await expect(page.locator("#email-template-variables-error")).toBeFocused();
  expect(
    await db.emailTemplateOverride.count({ where: { createdByAdminUserId: adminProfile.id } }),
  ).toBe(0);

  await subject.fill("Pedido {{orderNumber}} en ");
  const assistant = page.locator("details").filter({ hasText: /Insertar en (asunto|versión)/ });
  await assistant.locator("summary").click();
  await setCursor(subject, "Pedido {{orderNumber}} en ");
  await assistant
    .getByRole("button", { name: "Insertar Nombre de la tienda", exact: true })
    .click();
  await expect(subject).toHaveValue("Pedido {{orderNumber}} en {{storeName}}");

  await text.fill(
    "Pedido {{orderNumber}} en {{storeName}} por {{totalCop}}. Recibo: {{receiptUrl}}. ",
  );
  await setCursor(text, "Recibo: {{receiptUrl}}. ");
  await assistant
    .getByRole("button", { name: "Insertar bloque Baja de comunicaciones", exact: true })
    .click();
  await expect(text).toHaveValue(/\{\{unsubscribeUrl\}\}$/);
  await expect(page.locator('input[name="variables"]')).toHaveValue(
    "orderNumber,receiptUrl,storeName,totalCop,unsubscribeUrl",
  );
  await expect(
    page.frameLocator('iframe[title="Vista previa HTML de la plantilla"]').locator("body"),
  ).toContainText(storeConfig.name);
  await expect(
    page.frameLocator('iframe[title="Vista previa HTML de la plantilla"]').locator("body"),
  ).toContainText("[Número de pedido]");

  await html.fill("<script>alert(1)</script>");
  await save.click();
  await expect(page.locator("#email-template-html-error")).toContainText("scripts, formularios");
  expect(
    await db.emailTemplateOverride.count({ where: { createdByAdminUserId: adminProfile.id } }),
  ).toBe(0);
  await html.fill(originalHtml);

  const templatesTab = page.getByRole("tab", { name: /^Plantillas y versiones/ });
  const eventsTab = page.getByRole("tab", { name: /^Eventos de correo/ });
  await templatesTab.focus();
  await templatesTab.press("ArrowRight");
  await expect(eventsTab).toHaveAttribute("aria-selected", "true");
  await expect(eventsTab).toBeFocused();
  await eventsTab.press("Home");
  await expect(templatesTab).toHaveAttribute("aria-selected", "true");
  await expect(subject).toHaveValue("Pedido {{orderNumber}} en {{storeName}}");
  await page.getByLabel("Publicar esta versión y archivar la vigente anterior").uncheck();
  await save.click();
  await expect(page.getByText(/Plantilla .* versionada/)).toBeVisible();

  const saved = await db.emailTemplateOverride.findFirstOrThrow({
    where: { createdByAdminUserId: adminProfile.id, templateKey: "order.confirmed" },
    orderBy: { createdAt: "desc" },
  });
  expect(saved).toMatchObject({
    subject: "Pedido {{orderNumber}} en {{storeName}}",
    status: "DRAFT",
    variables: ["orderNumber", "receiptUrl", "storeName", "totalCop", "unsubscribeUrl"],
  });
  await csp.assertZeroCspViolations("/admin/comunicaciones");
});

const cmsVisualRoutes = [
  { path: "/admin/paginas", tabs: [] },
  { path: "/admin/paginas/nuevo", tabs: [] },
  {
    path: "/admin/paginas/[id]",
    tabs: ["Página y publicación", "Bloques y versiones"],
  },
  { path: "/admin/medios", tabs: [] },
  { path: "/admin/redirecciones", tabs: [] },
  { path: "/admin/comunicaciones", tabs: ["Plantillas y versiones", "Eventos de correo"] },
] as const;

for (const route of cmsVisualRoutes) {
  test(`U4 ${route.path} tabs, WCAG 2.1 AA and layouts fit both viewports`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(300_000);
    const csp = await attachCspCollector(page);
    await authenticateAdmin(page);
    const routePath =
      route.path === "/admin/paginas/[id]" ? `/admin/paginas/${fixturePageId}` : route.path;
    const response = await page.goto(routePath, { waitUntil: "domcontentloaded" });
    expect(response?.status(), `Status for ${routePath}`).toBe(200);
    await expect(page.locator("h1").first()).toBeVisible();
    for (const viewport of [
      { width: 375, height: 812, label: "375px" },
      { width: 1440, height: 900, label: "1440px" },
    ]) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      if (route.tabs.length === 0) {
        await expectAccessibleAndNoOverflow(page, `${routePath} ${viewport.label}`);
        await capture(
          page,
          testInfo,
          `${route.path.replaceAll(/[^a-zA-Z0-9]+/g, "-")}-${viewport.label}`,
        );
        continue;
      }
      for (const label of route.tabs) {
        const tab = page.getByRole("tab", { name: new RegExp(`^${label}`) });
        await tab.click();
        await expect(tab).toHaveAttribute("aria-selected", "true");
        const panelId = await tab.getAttribute("aria-controls");
        expect(panelId).toBeTruthy();
        await expect(page.locator(`[id="${panelId}"]`)).toBeVisible();
        const emailPreview =
          routePath === "/admin/comunicaciones" && label === "Plantillas y versiones";
        await expectAccessibleAndNoOverflow(
          page,
          `${routePath} ${label} ${viewport.label}`,
          !emailPreview,
        );
        if (emailPreview) {
          await expectEmailPreviewAccessible(page, `${routePath} ${viewport.label}`);
        }
        await capture(
          page,
          testInfo,
          `${route.path.replaceAll(/[^a-zA-Z0-9]+/g, "-")}-${label.replaceAll(" ", "-")}-${viewport.label}`,
        );
      }
    }
    await csp.assertZeroCspViolations(routePath);
  });
}

test("U4 CMS deep link selects the mounted block tab", async ({ page }) => {
  const csp = await attachCspCollector(page);
  await authenticateAdmin(page);
  await page.goto(`/admin/paginas/${fixturePageId}#block-${fixtureBlockId}`, {
    waitUntil: "domcontentloaded",
  });
  await expect(page.getByRole("tab", { name: /^Bloques y versiones/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.locator(`#block-${fixtureBlockId}`)).toBeVisible();
  await csp.assertZeroCspViolations(`/admin/paginas/${fixturePageId}#block`);
});
