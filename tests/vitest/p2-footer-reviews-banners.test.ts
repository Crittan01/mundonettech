import { describe, expect, it } from "vitest";

import {
  buildWhatsAppUrl,
  formatProductWhatsAppMessage,
  parseStorefrontConfig,
  resolveStorefrontConfig,
} from "../../packages/cms/dist/index.js";
import { storeConfig } from "../../config/dist/store.config.js";
import { adminNavigation, hasAdminPermission } from "../../packages/core/dist/index.js";
import { groupAdminNavigation } from "../../apps/web/components/admin/admin-nav-groups";

describe("P2 storefrontConfig, WhatsApp helpers, and Admin Newsletter RBAC", () => {
  it("resolves Golden Fallback defaults when DB storefrontConfig is empty or malformed", () => {
    const fallback = {
      announcementBar: storeConfig.storefront.announcementBar,
      whatsapp: storeConfig.storefront.whatsapp,
      footer: storeConfig.storefront.footer,
      paymentMethods: storeConfig.storefront.paymentMethods,
      promoBanner: storeConfig.storefront.promoBanner,
    };

    const fromEmpty = resolveStorefrontConfig({}, fallback);
    expect(fromEmpty.whatsapp.floatingEnabled).toBe(true);
    expect(fromEmpty.whatsapp.productMessageTemplate).toContain("{{productName}}");
    expect(fromEmpty.footer.supportEmail).toBe("servicioalcliente@mundonettech.co");
    expect(fromEmpty.paymentMethods.wompi).toBe(true);
    expect(fromEmpty.paymentMethods.nequi).toBe(true);
    expect(fromEmpty.promoBanner.cmsPageSlug).toBe("promo-home");

    const fromMalformed = resolveStorefrontConfig({ unknownField: 123 }, fallback);
    expect(fromMalformed.announcementBar.id).toBe(storeConfig.storefront.announcementBar.id);
    expect(fromMalformed.paymentMethods.pse).toBe(true);
  });

  it("rejects HTML, control characters, unsafe social links, and unknown fields in storefrontConfig", () => {
    expect(() =>
      parseStorefrontConfig({
        whatsapp: { defaultMessage: "<script>alert(1)</script>" },
      }),
    ).toThrow();

    expect(() =>
      parseStorefrontConfig({
        footer: {
          socialLinks: {
            instagram: "javascript:alert(1)",
          },
        },
      }),
    ).toThrow();

    expect(() =>
      parseStorefrontConfig({
        footer: {
          socialLinks: {
            facebook: "http://insecure.example.com/page",
          },
        },
      }),
    ).toThrow();

    expect(() =>
      parseStorefrontConfig({
        promoBanner: {
          enabled: true,
          id: "promo-1",
          title: "Oferta",
          body: "Detalle",
          ctaLabel: "Ver",
        },
      }),
    ).toThrow();

    expect(() =>
      parseStorefrontConfig({
        promoBanner: {
          enabled: true,
          id: "promo-1",
          title: "Oferta",
          body: "Detalle",
          ctaLabel: "Ver",
          ctaHref: "javascript:alert(1)",
        },
      }),
    ).toThrow();

    expect(() =>
      parseStorefrontConfig({
        promoBanner: {
          enabled: true,
          id: "promo-1",
          title: "Oferta",
          body: "Detalle",
          ctaLabel: "Ver",
          ctaHref: "//evil.example/promo",
        },
      }),
    ).toThrow();

    expect(() =>
      parseStorefrontConfig({
        promoBanner: {
          enabled: true,
          id: "promo-1",
          title: "",
          body: "",
        },
      }),
    ).toThrow();

    expect(() =>
      parseStorefrontConfig({
        extraSection: {},
      }),
    ).toThrow();

    const validSocial = parseStorefrontConfig({
      footer: {
        socialLinks: {
          instagram: "https://instagram.com/mundonettech",
          linkedin: "https://linkedin.com/company/mundonettech",
        },
      },
    });
    expect(validSocial.footer?.socialLinks?.instagram).toBe("https://instagram.com/mundonettech");
  });

  it("builds valid WhatsApp URLs and formats product templates safely", () => {
    const url = buildWhatsAppUrl("+573001112233", "Hola MundoNetTech");
    expect(url).toBe("https://wa.me/573001112233?text=Hola%20MundoNetTech");

    expect(buildWhatsAppUrl(null, "Hola")).toBeNull();
    expect(buildWhatsAppUrl("3001112233", "Hola")).toBeNull();
    expect(buildWhatsAppUrl("+00123", "Hola")).toBeNull();

    const productMsg = formatProductWhatsAppMessage(
      "Hola, consulto por {{productName}}.",
      "Audífonos Pro\nANC",
    );
    expect(productMsg).toBe("Hola, consulto por Audífonos Pro ANC.");
  });

  it("gates /admin/newsletter navigation strictly by crm:read permission", () => {
    const allRoles = [
      "SUPERADMIN",
      "OPERATIONS_MANAGER",
      "STORE_MANAGER",
      "INVENTORY_BUYER",
      "FULFILLMENT",
      "CUSTOMER_SUPPORT",
      "FINANCE_ANALYST",
      "CMS_EDITOR",
    ] as const;

    let allowedCount = 0;
    let deniedCount = 0;

    for (const role of allRoles) {
      const items = adminNavigation(role);
      const canReadCrm = hasAdminPermission(role, "crm:read");
      expect(items.some((item) => item.href === "/admin/newsletter")).toBe(canReadCrm);
      if (canReadCrm) {
        allowedCount += 1;
        const groups = groupAdminNavigation(items);
        const marketingGroup = groups.find((group) => group.id === "marketing");
        expect(marketingGroup?.items.some((item) => item.href === "/admin/newsletter")).toBe(true);
      } else {
        deniedCount += 1;
      }
    }

    expect(allowedCount).toBeGreaterThan(0);
    expect(deniedCount).toBeGreaterThan(0);
  });
});
