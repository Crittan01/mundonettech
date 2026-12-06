import { describe, expect, it } from "vitest";

import { renderCmsBlock, storefrontConfigSchema } from "../../packages/cms/dist/index.js";
import {
  buildCollectionPageJsonLd,
  buildOrganizationJsonLd,
  buildWebSiteJsonLd,
  parseWholeCopToCents,
  sanitizeAuditValue,
} from "../../packages/core/dist/index.js";
import {
  buildFramedVisualStyle,
  resolveCatalogCardImages,
  resolveCatalogThumbnailUrl,
  resolveMediaFraming,
} from "../../apps/web/components/catalog/media-url";

describe("Corte 2 certification unit contracts", () => {
  it("redacts natural-person holderName and displayName inside AdminActionLog metadata", () => {
    const sanitized = sanitizeAuditValue({
      after: {
        storefrontConfig: {
          legalIdentity: {
            entityType: "NATURAL_PERSON",
            holderName: "Juan Pérez Gómez",
            taxId: "1020304050",
            city: "Bogotá D.C.",
          },
        },
        displayName: "Admin Titular",
      },
    }) as {
      after: {
        storefrontConfig: {
          legalIdentity: Record<string, unknown>;
        };
        displayName: unknown;
      };
    };

    expect(sanitized.after.storefrontConfig.legalIdentity.holderName).toBe("[redactado]");
    expect(sanitized.after.storefrontConfig.legalIdentity.taxId).toBe("[redactado]");
    expect(sanitized.after.storefrontConfig.legalIdentity.city).toBe("Bogotá D.C.");
    expect(sanitized.after.displayName).toBe("[redactado]");
  });

  it("rejects oversized digit strings in parseWholeCopToCents before BigInt allocation", () => {
    expect(parseWholeCopToCents("150000")).toBe("15000000");
    expect(parseWholeCopToCents("0000000000000100")).toBe("10000");
    expect(() => parseWholeCopToCents("9".repeat(80_000))).toThrow(RangeError);
    expect(() => parseWholeCopToCents("9".repeat(18))).toThrow(RangeError);
  });

  it("allows interpolated CMS tokens to exceed authoring maxLength without HTTP 500 while still blocking HTML and unsafe links", () => {
    const longPromise =
      "Despachos verificados a más de mil cien municipios de Colombia con trazabilidad en línea, seguimiento por guía, empaque de protección reforzado y soporte directo durante toda la entrega de tu pedido tecnológico.";
    expect(() =>
      renderCmsBlock(
        "HERO",
        {
          heading: "Envío: {{policies.delivery_promise}}",
          primaryCta: { label: "Explorar", href: "/productos" },
        },
        { "policies.delivery_promise": longPromise },
      ),
    ).toThrow();
    const rendered = renderCmsBlock(
      "HERO",
      {
        heading: "Envío: {{policies.delivery_promise}}",
        primaryCta: { label: "Explorar", href: "/productos" },
      },
      { "policies.delivery_promise": longPromise },
      { allowExpandedLength: true },
    );
    expect(rendered.heading).toBe(`Envío: ${longPromise}`);
    expect(rendered.heading.length).toBeGreaterThan(160);

    expect(() =>
      renderCmsBlock(
        "HERO",
        { heading: "{{unsafe}}" },
        { unsafe: "<script>alert(1)</script>" },
        { allowExpandedLength: true },
      ),
    ).toThrow();

    expect(() =>
      renderCmsBlock(
        "CTA",
        {
          title: "Oferta",
          primaryCta: { label: "Ver", href: "https://evil.example/{{bad}}" },
        },
        { bad: "path<tag>" },
        { allowExpandedLength: true },
      ),
    ).toThrow();
  });

  it("requires a title when promoBanner is enabled without a cmsPageSlug", () => {
    const missingTitle = storefrontConfigSchema.safeParse({
      promoBanner: {
        enabled: true,
        id: "camp-1",
        cmsPageSlug: "",
        badge: "Promo",
        title: "",
        body: "Solo cuerpo sin título",
      },
    });
    expect(missingTitle.success).toBe(false);

    const titleOnly = storefrontConfigSchema.safeParse({
      promoBanner: {
        enabled: true,
        id: "camp-2",
        cmsPageSlug: "",
        title: "Título válido",
        body: "",
      },
    });
    expect(titleOnly.success).toBe(true);
  });

  it("builds Organization, WebSite SearchAction, and CollectionPage/ItemList JSON-LD safely", () => {
    const org = buildOrganizationJsonLd({
      name: "Tienda Demo",
      url: "https://example.co",
      email: "soporte@example.co",
      logo: "https://example.co/opengraph-image.png",
    });
    expect(org.email).toBe("soporte@example.co");
    expect(org.logo).toBe("https://example.co/opengraph-image.png");

    const site = buildWebSiteJsonLd({
      name: "Tienda Demo",
      url: "https://example.co",
      locale: "es-CO",
      searchUrlTemplate: "https://example.co/productos?q={search_term_string}",
    });
    expect(site.potentialAction).toEqual({
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: "https://example.co/productos?q={search_term_string}",
      },
      "query-input": "required name=search_term_string",
    });

    const collection = buildCollectionPageJsonLd({
      name: "Audio",
      description: "Audífonos y parlantes verificados.",
      url: "https://example.co/categoria/audio",
      totalItems: 4,
      items: [
        {
          name: "Audífonos Pro",
          url: "https://example.co/producto/audifonos-pro",
          imageUrl: "https://media.example.co/a.webp",
        },
      ],
    });
    expect(collection["@type"]).toBe("CollectionPage");
    expect(collection.mainEntity.numberOfItems).toBe(4);
    expect(collection.mainEntity.itemListElement[0]?.position).toBe(1);
  });

  it("never returns .glb/.mp4 binaries as quick-search thumbnails, picks 480w webp, and builds framing styles", () => {
    const hash = "a".repeat(64);
    const glbOnly = resolveCatalogCardImages(
      [
        {
          id: "m1",
          variantId: null,
          mediaType: "MODEL_3D",
          storageKey: `catalog/${hash}/model.glb`,
          posterKey: null,
          usdzKey: null,
          altText: "Modelo 3D",
          width: null,
          height: null,
          displayFit: "CONTAIN",
          displayScale: 100,
          focalX: 0.5,
          focalY: 0.5,
          frames: [],
        },
      ],
      "Producto 3D",
      "https://media.example.co",
    );
    expect(glbOnly.primary).toBeNull();

    const imageSet = resolveCatalogCardImages(
      [
        {
          id: "m2",
          variantId: null,
          mediaType: "IMAGE",
          storageKey: `catalog/${hash}/1920.webp`,
          posterKey: null,
          usdzKey: null,
          altText: "",
          width: 1920,
          height: 1440,
          displayFit: "COVER",
          displayScale: 115,
          focalX: 0.25,
          focalY: 0.75,
          frames: [],
        },
      ],
      "Audífonos Estudio",
      "https://media.example.co",
    );
    expect(imageSet.primary).not.toBeNull();
    expect(imageSet.primary?.alt).toBe("Audífonos Estudio");
    expect(resolveCatalogThumbnailUrl(imageSet.primary!, "https://media.example.co")).toBe(
      `https://media.example.co/catalog/${hash}/480.webp`,
    );

    const framing = resolveMediaFraming(imageSet.primary!.media);
    expect(framing.displayFit).toBe("COVER");
    expect(buildFramedVisualStyle(framing)).toEqual({
      objectPosition: "25% 75%",
      transform: "scale(1.15)",
      transformOrigin: "25% 75%",
    });
  });
});
