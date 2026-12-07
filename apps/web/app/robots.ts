import { storeConfig } from "@mundonettech/config/store";
import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/api/feeds/"],
      disallow: [
        "/admin",
        "/admin/",
        "/mi-cuenta",
        "/mi-cuenta/",
        "/ingresar",
        "/registro",
        "/recuperar",
        "/verificar-correo",
        "/rastrear",
        "/api/",
        "/email",
        "/email/",
        "/carrito",
        "/carrito/",
        "/checkout",
        "/checkout/",
        "/recibo",
        "/recibo/",
        "/pagar",
        "/pagar/",
        "/pedido",
        "/pedido/",
        "/referido",
        "/referido/",
        "/propuesta",
        "/propuesta/",
      ],
    },
    sitemap: new URL("/sitemap.xml", storeConfig.url).toString(),
    host: storeConfig.url,
  };
}
