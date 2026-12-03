import { describe, expect, it } from "vitest";

import { legalConfig } from "../../config/dist/legal.config.js";
import { storeConfig } from "../../config/dist/store.config.js";
import {
  assertNoUnresolvedTokens,
  buildCanonicalStoreTokens,
  canonicalStoreTokenNames,
  CmsService,
  CmsValidationError,
  hasUnresolvedTokens,
  interpolateOptionalCmsText,
  renderCmsBlock,
  resolveStorefrontConfig,
  storefrontConfigSchema,
} from "../../packages/cms/dist/index.js";
import {
  adminContextualHelpByPrefix,
  adminNavigation,
  adminRoleMatrix,
  adminRoles,
  resolveAdminContextualHelp,
} from "../../packages/core/dist/index.js";
import {
  buildLegalConfiguration,
  interpolateLegalText,
  LegalConfigurationError,
  resolveLegalConfiguration,
} from "../../packages/legal-co/dist/index.js";
import { resolveLiveEditTarget } from "../../apps/web/components/cms/live-edit-overlay";
import {
  readBoundedLiveEditReturnTo,
  sanitizeStorefrontReturnTo,
} from "../../apps/web/lib/security/live-edit";

describe("P6 canonical tokens, StoreSettings policies, legal resolution and admin help", () => {
  it("resolves storefrontConfig policies with Golden Fallback and rejects HTML or extra keys", () => {
    const resolved = resolveStorefrontConfig(
      {
        policies: {
          deliveryPromiseText: "Despachos en 48 horas hábiles en ciudades principales.",
          warrantySummary: "Garantía oficial directa en Colombia.",
        },
      },
      {
        announcementBar: storeConfig.storefront.announcementBar,
        whatsapp: storeConfig.storefront.whatsapp,
        footer: storeConfig.storefront.footer,
        paymentMethods: storeConfig.storefront.paymentMethods,
        promoBanner: storeConfig.storefront.promoBanner,
        policies: storeConfig.storefront.policies,
      },
    );
    expect(resolved.policies.deliveryPromiseText).toBe(
      "Despachos en 48 horas hábiles en ciudades principales.",
    );
    expect(resolved.policies.warrantySummary).toBe("Garantía oficial directa en Colombia.");

    const fallbackResolved = resolveStorefrontConfig(undefined, {
      announcementBar: storeConfig.storefront.announcementBar,
      policies: storeConfig.storefront.policies,
    });
    expect(fallbackResolved.policies.deliveryPromiseText).toBe(
      storeConfig.storefront.policies.deliveryPromiseText,
    );

    expect(() =>
      storefrontConfigSchema.parse({
        policies: {
          deliveryPromiseText: "<script>alert(1)</script>",
        },
      }),
    ).toThrow();
    expect(() =>
      storefrontConfigSchema.parse({
        policies: {
          unknownPolicyKey: "nope",
        },
      }),
    ).toThrow();

    const legalResolved = resolveStorefrontConfig(
      {
        legalIdentity: {
          entityType: "NATURAL_PERSON",
          holderName: "Titular de Prueba",
          taxId: "1.012.345.678-9",
          notificationAddress: "Calle 100 # 15-20",
          city: "Bogotá D.C.",
          privacyEmail: "privacidad@mundonettech.co",
          b2bEmail: "empresas@mundonettech.co",
          ordersEmail: "pedidos@mundonettech.co",
        },
      },
      {
        announcementBar: storeConfig.storefront.announcementBar,
        legalIdentity: storeConfig.storefront.legalIdentity,
      },
    );
    expect(legalResolved.legalIdentity.holderName).toBe("Titular de Prueba");
    expect(legalResolved.legalIdentity.taxId).toBe("1.012.345.678-9");
    expect(legalResolved.legalIdentity.b2bEmail).toBe("empresas@mundonettech.co");
    expect(legalResolved.legalIdentity.ordersEmail).toBe("pedidos@mundonettech.co");

    expect(() =>
      storefrontConfigSchema.parse({
        legalIdentity: { taxId: "NIT-INVALIDO<script>" },
      }),
    ).toThrow();
    expect(() =>
      storefrontConfigSchema.parse({
        legalIdentity: { holderName: "<b>Mal</b>" },
      }),
    ).toThrow();
  });

  it("resolves every canonical token across CMS blocks and all 8 Colombian legal documents without unresolved markers", () => {
    const tokens = buildCanonicalStoreTokens({
      storeName: storeConfig.name,
      domain: storeConfig.domain,
      siteUrl: storeConfig.url,
      currency: storeConfig.currency,
      locale: storeConfig.locale,
      timeZone: storeConfig.timeZone,
      supportEmail: "soporte-vivo@mundonettech.co",
      privacyEmail: "privacidad@mundonettech.co",
      whatsappE164: "+573105551234",
      businessHours: "Lun–Vie 9:00 a. m. – 5:00 p. m.",
      warrantySummary: "Garantía directa de 12 meses en Colombia.",
      deliveryPromiseText: "Entrega verificada DANE en 5 días hábiles.",
      deliveryPromiseDays: 15,
      daneCoverageText: "Cobertura nacional en 1.122 municipios.",
      privacyPolicyVersion: "2.4.0",
      taxRegime: "NO_RESPONSABLE_IVA",
      legalEntityType: "NATURAL_PERSON",
      legalHolderName: "Ana María Ejemplo",
      legalTaxId: "1.012.345.678-9",
      legalNotificationAddress: "Carrera 7 # 71-21",
      legalCity: "Bogotá D.C.",
      b2bEmail: "empresas@mundonettech.co",
      ordersEmail: "pedidos@mundonettech.co",
    });

    for (const tokenName of canonicalStoreTokenNames) {
      expect(tokens[tokenName]).toBeTruthy();
    }

    const baseLegal = buildLegalConfiguration(legalConfig);
    const resolvedLegal = resolveLegalConfiguration(baseLegal, tokens, {
      legalName: "Ana María Ejemplo",
      contactEmail: "soporte-vivo@mundonettech.co",
      privacyPolicyVersion: "2.4.0",
      entityType: "NATURAL_PERSON",
      taxId: "1.012.345.678-9",
      notificationAddress: "Carrera 7 # 71-21",
      city: "Bogotá D.C.",
      taxRegime: "NO_RESPONSABLE_IVA",
    });

    expect(resolvedLegal.operator.contactEmail).toBe("soporte-vivo@mundonettech.co");
    expect(resolvedLegal.operator.legalName).toBe("Ana María Ejemplo");
    expect(resolvedLegal.operator.taxId).toBe("1.012.345.678-9");
    expect(resolvedLegal.operator.notificationAddress).toBe("Carrera 7 # 71-21");
    expect(resolvedLegal.documents).toHaveLength(8);
    for (const doc of resolvedLegal.documents) {
      expect(hasUnresolvedTokens(doc.title)).toBe(false);
      assertNoUnresolvedTokens(doc.summary, doc.slug);
      if (["privacidad", "tratamiento-datos-personales", "cookies"].includes(doc.slug)) {
        expect(doc.version).toBe("2.4.0");
      }
      for (const section of doc.sections) {
        assertNoUnresolvedTokens(section.title, `${doc.slug}:${section.id}`);
        for (const p of section.paragraphs) {
          assertNoUnresolvedTokens(p, `${doc.slug}:${section.id}`);
        }
        for (const b of section.bullets ?? []) {
          assertNoUnresolvedTokens(b, `${doc.slug}:${section.id}`);
        }
      }
    }

    const serializedLegal = JSON.stringify(resolvedLegal);
    expect(serializedLegal).not.toContain("{{");
    expect(serializedLegal).not.toContain("}}");
    expect(serializedLegal).toContain("soporte-vivo@mundonettech.co");
    expect(serializedLegal).toContain("+573105551234");
    expect(serializedLegal).toContain("Entrega verificada DANE en 5 días hábiles.");
    expect(serializedLegal).toContain("Garantía directa de 12 meses en Colombia.");

    const renderedBlock = renderCmsBlock(
      "CTA",
      {
        title: "Atención en {{razon_social}}",
        body: "Escríbenos a {{correo}} o {{whatsapp}} ({{horario}}).",
        primaryCta: { label: "Ir al catálogo", href: "/productos" },
      },
      tokens,
    );
    expect(renderedBlock.body).toContain("soporte-vivo@mundonettech.co");
    expect(renderedBlock.body).toContain("+573105551234");
    expect(hasUnresolvedTokens(renderedBlock.body ?? "")).toBe(false);
  });

  it("rejects unknown, malformed, or unsafe token substitutions in legal and CMS texts", () => {
    expect(() => interpolateLegalText("Hola {{desconocido}}", { correo: "a@b.co" })).toThrow(
      LegalConfigurationError,
    );
    expect(() => interpolateLegalText("Hola {{correo", { correo: "a@b.co" })).toThrow(
      LegalConfigurationError,
    );
    expect(() =>
      interpolateLegalText("Hola {{correo}}", { correo: "<script>alert(1)</script>" }),
    ).toThrow(LegalConfigurationError);
    expect(hasUnresolvedTokens("Texto con {{pendiente}}")).toBe(true);
    expect(() => assertNoUnresolvedTokens("Texto con {{pendiente}}", "test")).toThrow();
    expect(() => interpolateOptionalCmsText("Hola {{pendiente}}", {})).toThrow();
  });

  it("sanitizes nested token/HTML smuggling in cleanTokenValue to a fixed point with Golden Fallback", () => {
    const tokens = buildCanonicalStoreTokens({
      storeName: storeConfig.name,
      domain: storeConfig.domain,
      siteUrl: storeConfig.url,
      currency: storeConfig.currency,
      locale: storeConfig.locale,
      timeZone: storeConfig.timeZone,
      supportEmail: "{{}}",
      privacyEmail: "privacidad@mundonettech.co",
      whatsappE164: "+573001112233",
      businessHours: "{}}{ Horario seguro",
      warrantySummary: "<<script>Garantía",
      deliveryPromiseText: "{{}}",
      deliveryPromiseDays: 10,
      daneCoverageText: "Cobertura DANE",
      privacyPolicyVersion: "1.2.0",
    });

    expect(tokens.correo).toBe(`contacto@${storeConfig.domain}`);
    expect(tokens.horario).not.toContain("{{");
    expect(tokens.horario).not.toContain("}}");
    expect(tokens.garantia).not.toMatch(/<[a-zA-Z!/]/);
    expect(tokens.promesa_entrega).toContain("10 días calendario");
    expect(() =>
      resolveLegalConfiguration(buildLegalConfiguration(legalConfig), tokens),
    ).not.toThrow();
  });

  it("rejects unresolved tokens or post-interpolation overflow in CmsService page metadata", async () => {
    const tokens = buildCanonicalStoreTokens({
      storeName: storeConfig.name,
      domain: storeConfig.domain,
      siteUrl: storeConfig.url,
      currency: storeConfig.currency,
      locale: storeConfig.locale,
      timeZone: storeConfig.timeZone,
      supportEmail: "soporte@mundonettech.co",
      privacyEmail: "privacidad@mundonettech.co",
      whatsappE164: "+573001112233",
      businessHours: "Lun–Vie",
      warrantySummary: "G".repeat(180),
      deliveryPromiseText: "Entrega rápida",
      deliveryPromiseDays: 5,
      daneCoverageText: "Colombia",
      privacyPolicyVersion: "1.2.0",
    });
    const cms = new CmsService({} as never, tokens);
    const audit = {
      actorAdminUserId: "00000000-0000-4000-8000-000000000001",
      ipHash: new Uint8Array(32),
      userAgentHash: null,
    };
    await expect(
      cms.createPage({ slug: "promo-bad", title: "Oferta {{desconocido}}" }, [], audit),
    ).rejects.toThrow(CmsValidationError);
    await expect(
      cms.createPage(
        { slug: "promo-overflow", title: `${"A".repeat(40)} {{garantia}}` },
        [],
        audit,
      ),
    ).rejects.toThrow(CmsValidationError);
  });

  it("hardens sanitizeStorefrontReturnTo, readBoundedLiveEditReturnTo and resolveLiveEditTarget against encoding bypass, 413 DoS, traversal and RBAC leaks", async () => {
    expect(sanitizeStorefrontReturnTo("/productos?page=2#top")).toBe("/productos?page=2#top");
    expect(sanitizeStorefrontReturnTo("https://evil.test/")).toBe("/");
    expect(sanitizeStorefrontReturnTo("//evil.test/")).toBe("/");
    expect(sanitizeStorefrontReturnTo("/productos/../admin")).toBe("/");
    expect(sanitizeStorefrontReturnTo("/admin.json")).toBe("/");
    expect(sanitizeStorefrontReturnTo("/%61dmin")).toBe("/");
    expect(sanitizeStorefrontReturnTo("/%61dmin/configuracion")).toBe("/");
    expect(sanitizeStorefrontReturnTo("/productos/%2e%2e/admin")).toBe("/");
    expect(sanitizeStorefrontReturnTo("/%2f/evil.test")).toBe("/");
    expect(sanitizeStorefrontReturnTo("/%5cevil.test")).toBe("/");
    expect(sanitizeStorefrontReturnTo("/%ZZ")).toBe("/");
    expect(sanitizeStorefrontReturnTo("/productos/guía—2026")).toBe(
      "/productos/gu%C3%ADa%E2%80%942026",
    );
    expect(sanitizeStorefrontReturnTo(`/${"a".repeat(310)}`)).toBe("/");

    const okRequest = new Request("https://mundonettech.co/api/admin/live-edit/enable", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "returnTo=%2Fproductos%3Fpage%3D2",
    });
    expect(await readBoundedLiveEditReturnTo(okRequest)).toEqual({
      ok: true,
      returnTo: "/productos?page=2",
    });

    const encodedAdminRequest = new Request("https://mundonettech.co/api/admin/live-edit/disable", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "returnTo=%2F%2561dmin",
    });
    expect(await readBoundedLiveEditReturnTo(encodedAdminRequest)).toEqual({
      ok: true,
      returnTo: "/",
    });

    const oversizedRequest = new Request("https://mundonettech.co/api/admin/live-edit/disable", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: `returnTo=${"a".repeat(5_000)}`,
    });
    expect(await readBoundedLiveEditReturnTo(oversizedRequest)).toEqual({
      ok: false,
      status: 413,
    });

    const pageId = "00000000-0000-4000-8000-000000000010";
    const blockId = "00000000-0000-4000-8000-000000000020";
    expect(resolveLiveEditTarget("settings:announcement-bar", [], false)).toBeNull();
    expect(resolveLiveEditTarget("settings:announcement-bar", [], true)).toBe(
      "/admin/configuracion#settings-announcement-message",
    );
    expect(resolveLiveEditTarget(`cms:page:${pageId}:block:${blockId}`, [], false)).toBe(
      `/admin/paginas/${pageId}#block-${blockId}`,
    );
  });

  it("covers all 39 canonical admin routes in contextual help and builds the 8-role x 3-ring RBAC matrix", () => {
    expect(adminContextualHelpByPrefix.length).toBeGreaterThanOrEqual(39);
    for (const item of adminNavigation("SUPERADMIN")) {
      const resolved = resolveAdminContextualHelp(item.href);
      expect(resolved.title.length).toBeGreaterThan(3);
      expect(resolved.checklist.length).toBeGreaterThan(0);
    }
    expect(
      resolveAdminContextualHelp("/admin/catalogo/00000000-0000-4000-8000-000000000001")
        .routePrefix,
    ).toBe("/admin/catalogo/");
    expect(
      resolveAdminContextualHelp("/admin/pedidos/00000000-0000-4000-8000-000000000001").routePrefix,
    ).toBe("/admin/pedidos/");

    const matrix = adminRoleMatrix();
    expect(matrix).toHaveLength(adminRoles.length);
    const cmsEditor = matrix.find((row) => row.role === "CMS_EDITOR");
    expect(cmsEditor?.ring).toBe(3);
    expect(cmsEditor?.areas.contenidoYConfig).toBe(true);
    expect(cmsEditor?.areas.finanzas).toBe(false);
    expect(cmsEditor?.areas.usuariosYAuditoria).toBe(false);
  });
});
