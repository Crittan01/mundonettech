import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";

async function expectAccessibleResponsive(page: Page, label: string) {
  for (const width of [1440, 375]) {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
    const report = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(report.violations, `${label} ${width}px axe violations`).toEqual([]);
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(
      overflow.scrollWidth,
      `${label} ${width}px horizontal overflow (${overflow.scrollWidth} > ${overflow.clientWidth})`,
    ).toBeLessThanOrEqual(overflow.clientWidth);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test("U5 auth and tracking normalize input and expose live accessible guidance", async ({
  page,
}) => {
  await page.goto("/registro", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("button", { name: "Crear cuenta" })).toBeEnabled();
  const registrationEmail = page.getByLabel(/^Correo electrónico(?:\s*\*)?$/);
  await registrationEmail.fill("PERSONA@EXAMPLE.TEST");
  await expect(registrationEmail).toHaveValue("persona@example.test");

  const password = page.getByLabel(/^Contraseña/);
  await password.fill("ClaveSegura123!");
  await expect(
    page.getByText("La contraseña cumple todos los criterios de seguridad."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Mostrar contraseña" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Ocultar contraseña" }).click();
  await expect(password).toHaveAttribute("type", "password");
  await expectAccessibleResponsive(page, "U5 registro");

  await page.goto("/rastrear", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("button", { name: "Enviar código de seguimiento" })).toBeEnabled();
  const orderCode = page.getByLabel("Número de pedido");
  await orderCode.fill("mnt2026100001");
  await expect(orderCode).toHaveValue("MNT-2026-100001");
  const trackingEmail = page.getByLabel(/^Correo electrónico(?:\s*\*)?$/);
  await trackingEmail.fill("correo-invalido");
  await trackingEmail.blur();
  await expect(trackingEmail).toHaveAttribute("aria-invalid", "true");
  await trackingEmail.fill("cliente@example.test");
  await expect(trackingEmail).not.toHaveAttribute("aria-invalid", "true");

  await page.getByRole("button", { name: "Ya tengo un código" }).click();
  const firstOtpDigit = page.getByLabel("Dígito 1 de 6");
  await firstOtpDigit.pressSequentially("ab");
  await expect(firstOtpDigit).toHaveValue("");
  await firstOtpDigit.fill("482913");
  for (const [index, digit] of [..."482913"].entries()) {
    await expect(page.getByLabel(`Dígito ${index + 1} de 6`)).toHaveValue(digit);
  }
  await expect(page.locator('input[type="hidden"][name="code"]')).toHaveValue("482913");
  await expectAccessibleResponsive(page, "U5 rastreo");
});

test("U5 B2B validates DIAN identity and serializes Colombian contact fields", async ({ page }) => {
  await page.goto("/empresas", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("button", { name: "Solicitar propuesta comercial" })).toBeEnabled();
  const nit = page.getByLabel("NIT con dígito de verificación");
  await nit.fill("800197268-0");
  await expect(nit).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator(`#${await nit.getAttribute("id")}-error`)).toContainText("esperado");
  await nit.fill("800197268");
  await nit.blur();
  await expect(nit).toHaveValue("800197268-4");
  await expect(page.locator('input[name="taxId"]')).toHaveValue("800197268-4");

  const email = page.getByLabel("Correo de trabajo");
  await email.fill("COMPRAS@EXAMPLE.TEST");
  await expect(email).toHaveValue("compras@example.test");
  const phone = page.getByLabel("Teléfono");
  await phone.fill("3005550101");
  await expect(phone).toHaveValue("300 555 0101");
  await expect(page.locator('input[name="phoneE164"]')).toHaveValue("+573005550101");
  await expectAccessibleResponsive(page, "U5 empresas");
});

test("U5 checkout blocks invalid steps and supports NIT plus dependent DANE search", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto("/producto/sony-wh-1000xm5", { waitUntil: "domcontentloaded" });
  const pdpQuantity = page.getByLabel(/^Cantidad(?:\s*\*)?$/);
  await pdpQuantity.fill("");
  await pdpQuantity.pressSequentially("abc1");
  await expect(pdpQuantity).toHaveValue("1");
  await page.getByRole("button", { name: "Añadir al carrito" }).click();
  await expect(page.getByText(/Producto añadido/)).toBeVisible();
  await page.goto("/checkout", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("button", { name: "Continuar al paso 2" })).toBeEnabled();
  await expectAccessibleResponsive(page, "U5 checkout paso 1");

  const email = page.getByLabel(/^Correo electrónico(?:\s*\*)?$/);
  await email.fill("correo-invalido");
  await page.getByRole("button", { name: "Continuar al paso 2" }).click();
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("button", { name: "Continuar al paso 2" })).toBeVisible();

  await email.fill(`u5-${randomUUID()}@example.test`);
  await page.getByLabel("Nombres").fill("Laura");
  await page.getByLabel("Apellidos").fill("Rodríguez");
  await page.getByLabel("Persona que recibe").fill("Laura Rodríguez");
  await page.getByLabel("Teléfono").fill("3001234567");
  await page.getByLabel("Tipo de documento").selectOption("NIT");
  const document = page.getByLabel("Documento de identidad");
  await document.fill("800197268");
  await document.blur();
  await expect(document).toHaveValue("800197268-4");
  await page.getByLabel("Tipo de documento").selectOption("CC");
  await document.fill("1020304050");
  const municipality = page.getByRole("combobox", { name: /^Ciudad o municipio/ });
  await municipality.fill("bogota");
  await expect(
    page.getByRole("listbox", { name: "Ciudades y municipios de Colombia" }),
  ).toBeVisible();
  await municipality.press("ArrowDown");
  await municipality.press("Enter");
  await expect(municipality).toHaveValue(/Bogotá, D\.C\./i);
  await expect(page.locator('input[name="departmentCode"]')).toHaveValue("11");
  await page.locator("#checkout-via-type").selectOption("Carrera");
  await page.locator("#checkout-via-number").fill("7");
  await page.locator("#checkout-cruce-number").fill("71-21");
  await expect(page.locator("#checkout-locality")).toHaveValue("chapinero");
  await page.getByRole("button", { name: "Continuar al paso 2" }).click();
  await expect(page.getByRole("button", { name: "Continuar al paso 3" })).toBeVisible();
  await expectAccessibleResponsive(page, "U5 checkout paso 2");
});

test("U5 catalog filters block letters, validate range and serialize exact COP query params", async ({
  page,
}) => {
  await page.goto("/productos", { waitUntil: "domcontentloaded" });
  const filterForm = page.getByRole("search", { name: "Filtros del catálogo" }).first();
  const minimum = filterForm.getByLabel(/Precio mínimo/);
  await expect(minimum).toBeVisible();
  await minimum.click();
  await minimum.pressSequentially("abc");
  await expect(minimum).toHaveValue("");
  await minimum.fill("150000");
  await minimum.blur();
  await expect(minimum).toHaveValue("150.000");

  const maximum = filterForm.getByLabel(/Precio máximo/);
  await maximum.fill("50000");
  await maximum.blur();
  await expect(maximum).toHaveAttribute("aria-invalid", "true");
  await expect(filterForm.getByText(/igual o mayor que el mínimo/)).toBeVisible();

  await minimum.fill("50000");
  await minimum.blur();
  await maximum.fill("150000");
  await maximum.blur();
  await expect(minimum).toHaveValue("50.000");
  await expect(maximum).toHaveValue("150.000");
  await expect(filterForm.locator('input[name="precioMin"]')).toHaveValue("50000");
  await expect(filterForm.locator('input[name="precioMax"]')).toHaveValue("150000");
  await filterForm.getByRole("button", { name: "Aplicar filtros" }).click();
  await page.waitForURL(/precioMin=50000.*precioMax=150000|precioMax=150000.*precioMin=50000/);
  await expectAccessibleResponsive(page, "U5 filtros de catálogo");
});

test("U5 newsletter validates and normalizes email without losing consent controls", async ({
  page,
}) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const newsletter = page.getByTestId("footer-newsletter");
  await expect(newsletter.getByRole("button", { name: "Suscribirme" })).toBeEnabled();
  const email = newsletter.locator('input[type="email"]');
  await email.fill("correo-invalido");
  await email.blur();
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await email.fill("CLUB@EXAMPLE.TEST");
  await expect(email).toHaveValue("club@example.test");
  await expect(newsletter.locator('input[type="checkbox"]')).toBeVisible();
  await expect(newsletter.getByRole("button", { name: "Suscribirme" })).toBeEnabled();
  await expectAccessibleResponsive(page, "U5 newsletter");
});
