import { describe, expect, it } from "vitest";

import { legalConfig } from "../../config/dist/legal.config.js";
import { storeConfig } from "../../config/dist/store.config.js";
import {
  assertNoUnresolvedTokens,
  buildCanonicalStoreTokens,
  canonicalStoreTokenNames,
  hasUnresolvedTokens,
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
    });

    for (const tokenName of canonicalStoreTokenNames) {
      expect(tokens[tokenName]).toBeTruthy();
    }

    const baseLegal = buildLegalConfiguration(legalConfig);
    const resolvedLegal = resolveLegalConfiguration(baseLegal, tokens, {
      contactEmail: "soporte-vivo@mundonettech.co",
      privacyPolicyVersion: "2.4.0",
    });

    expect(resolvedLegal.operator.contactEmail).toBe("soporte-vivo@mundonettech.co");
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
  });

  it("covers all 32 admin routes in contextual help and builds the 8-role x 3-ring RBAC matrix", () => {
    expect(adminContextualHelpByPrefix.length).toBeGreaterThanOrEqual(32);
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
