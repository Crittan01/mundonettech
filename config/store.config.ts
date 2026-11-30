export const storeConfig = {
  name: "MundoNetTech",
  domain: "mundonettech.co",
  url: "https://mundonettech.co",
  description: "Tecnología, audio, energía y accesorios multimarca en Colombia.",
  locale: "es-CO",
  countryCode: "CO",
  currency: "COP",
  timeZone: "America/Bogota",
  orderNumber: {
    prefix: "MNT",
    pattern: "MNT-YYYY-NNNN",
  },
  tax: {
    regime: "NO_RESPONSABLE_IVA",
    annualRevenueAlertUvt: 3500,
    uvtYear: 2026,
    uvtValueCents: "5237400",
  },
  checkout: {
    standardShippingCents: "0",
    deliveryPromiseDays: 30,
    reservationMinutes: 120,
  },
  modules: {
    retail: true,
    wholesale: true,
  },
  storefront: {
    privacyPolicyVersion: "1.1.0",
    codEnabled: true,
    whatsappE164: "+573001112233",
    announcementBar: {
      enabled: true,
      id: "colombia-dane-2026",
      message: "Envíos verificados DANE a toda Colombia y garantía trazable en cada referencia.",
      ctaLabel: "Explorar catálogo",
      ctaHref: "/productos",
    },
    whatsapp: {
      floatingEnabled: true,
      defaultMessage: "Hola MundoNetTech, necesito asesoría para elegir un producto.",
      productMessageTemplate:
        "Hola MundoNetTech, quiero consultar disponibilidad y detalles de {{productName}}.",
      b2bMessage:
        "Hola MundoNetTech, necesito una cotización corporativa o mayorista para mi empresa.",
      supportMessage: "Hola MundoNetTech, necesito ayuda con mi pedido, envío o garantía.",
    },
    footer: {
      supportEmail: "servicioalcliente@mundonettech.co",
      businessHours:
        "Lun–Vie 8:00 a. m. – 6:00 p. m. · Sáb 9:00 a. m. – 1:00 p. m. (hora Colombia)",
      daneCoverageText: "Cobertura nacional verificada DANE en toda Colombia",
      socialLinks: {
        instagram: null as string | null,
        facebook: null as string | null,
        youtube: null as string | null,
        tiktok: null as string | null,
        linkedin: null as string | null,
      },
    },
    paymentMethods: {
      wompi: true,
      visa: true,
      mastercard: true,
      pse: true,
      nequi: true,
      bancolombia: true,
      daviplata: true,
    },
    promoBanner: {
      enabled: true,
      id: "promo-colombia-2026",
      cmsPageSlug: "promo-home",
      badge: "Beneficio vigente",
      title: "Despachos verificados a toda Colombia",
      body: "Compra con precios en COP, trazabilidad por serial/IMEI y respaldo bajo Ley 1480.",
      ctaLabel: "Explorar novedades",
      ctaHref: "/productos",
    },
    policies: {
      deliveryPromiseText:
        "Despachos verificados DANE en toda Colombia (plazo legal máximo de 30 días calendario).",
      warrantySummary:
        "Garantía legal y del fabricante en Colombia con trazabilidad por serial o IMEI (Ley 1480 de 2011).",
    },
  },
} as const;

export type StoreConfig = typeof storeConfig;
