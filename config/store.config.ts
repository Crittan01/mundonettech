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
        "Despacho desde Bogotá D.C.: entrega propia en Bogotá (mismo día o siguiente día hábil según corte y zona) y envíos nacionales vía Aveonline en 2 a 5 días hábiles en ciudades principales y hasta 8 días hábiles en destinos especiales.",
      warrantySummary:
        "Garantía legal mínima de 12 meses en Colombia para productos nuevos por defectos de fabricación, o el plazo superior otorgado por el fabricante (Ley 1480 de 2011 y Decreto 735 de 2013).",
    },
    legalIdentity: {
      entityType: "NATURAL_PERSON" as const,
      holderName: null as string | null,
      taxId: null as string | null,
      notificationAddress: null as string | null,
      city: "Bogotá D.C.",
      privacyEmail: "privacidad@mundonettech.co",
      b2bEmail: "empresas@mundonettech.co",
      ordersEmail: "pedidos@mundonettech.co",
    },
  },
} as const;

export type StoreConfig = typeof storeConfig;
