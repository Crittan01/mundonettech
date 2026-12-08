export const operationalProviders = ["aveonline", "resend", "dian", "gemini", "meta"] as const;

export type OperationalProvider = (typeof operationalProviders)[number];
export type GuidedIntegrationProvider = OperationalProvider | "wompi" | "mercado-libre";

export interface IntegrationProviderGuide {
  readonly title: string;
  readonly credentials: readonly string[];
  readonly source: string;
  readonly sourceLabel: string;
  readonly sourceUrl: string;
  readonly environment: string;
  readonly impact: string;
  readonly warnings: readonly string[];
}

export const integrationProviderGuides: Readonly<
  Record<GuidedIntegrationProvider, IntegrationProviderGuide>
> = {
  wompi: {
    title: "Wompi · Web Checkout",
    credentials: [
      "Llave pública con prefijo pub_test_ o pub_prod_.",
      "Llave privada con prefijo prv_test_ o prv_prod_.",
      "Secreto de integridad y secreto de eventos del mismo modo y cuenta.",
    ],
    source:
      "En el panel de Wompi, abre la configuración de integración o llaves API del comercio. Copia las cuatro llaves de una misma cuenta; no uses llaves de otro comercio.",
    sourceLabel: "Abrir documentación de Wompi",
    sourceUrl: "https://docs.wompi.co/",
    environment:
      "LOCAL y STG solo admiten llaves de prueba. PRD solo admite llaves productivas; los cuatro prefijos deben coincidir.",
    impact:
      "Habilita el Web Checkout y la validación de eventos de pago. Los datos de tarjeta se ingresan únicamente en la página segura de Wompi.",
    warnings: [
      "Guardar o rotar no realiza un cobro ni contacta a Wompi.",
      "Las llaves privadas y secretos se cifran y no vuelven a mostrarse. Revocar impide nuevas operaciones con esa credencial.",
    ],
  },
  aveonline: {
    title: "Aveonline · Guías y conciliación",
    credentials: [
      "Usuario y contraseña de acceso operativo (en pruebas locales puedes usar la cuenta pública de demostración).",
      "ID y código de empresa, documento del remitente, razón social y correo operativo.",
      "ID de agente, ID de transportador habilitado (ej. 1009 Coordinadora, 29 Envía, 33 Servientrega, 1010 TCC) y los endpoints oficiales de autenticación, guías y conciliación.",
    ],
    source:
      "Consulta la documentación oficial de Aveonline o tu contrato comercial para obtener los identificadores de empresa, agente y transportador. El endpoint oficial de guías nacionales es https://app.aveonline.co/api/nal/v1.0/generarGuiaTransporteNacional.php; conserva {requestKey} en la URL de conciliación.",
    sourceLabel: "Abrir documentación de Aveonline",
    sourceUrl: "https://integraciones.aveonline.co/docs/introduccion/",
    environment:
      "Cada ambiente guarda una cuenta y endpoints independientes. En LOCAL y STG las guías se emiten en modo simulación seguro sin facturar; en PRD se bloquea la cuenta demo pública (15289) y solo se aceptan URL HTTPS públicas.",
    impact:
      "Habilita autenticación, generación de guías con código DANE de 8 dígitos y conciliación de envíos. Una configuración incorrecta puede impedir despachos, pero no cambia tarifas ni inventario.",
    warnings: [
      "No reemplaces {requestKey}: el servidor lo sustituye por la clave de solicitud al conciliar.",
      "Guardar o rotar no genera una guía ni llama a Aveonline. Usa «Probar conexión» para validar usuario, agente y transportador en solo lectura.",
    ],
  },
  resend: {
    title: "Resend + Svix · Correo transaccional",
    credentials: [
      "Llave API de Resend con prefijo re_.",
      "Correo y nombre de un remitente verificado; el correo de respuesta es opcional.",
      "Secreto de firma Svix con prefijo whsec_ y un secreto HMAC de baja en base64 o base64url de al menos 32 bytes.",
    ],
    source:
      "Crea la llave en API Keys de Resend y verifica el dominio o remitente en Domains. Copia el signing secret del webhook Svix configurado para este ambiente. Genera el secreto HMAC de baja en tu gestor de secretos; no lo reutilices de otro ambiente.",
    sourceLabel: "Abrir llaves API de Resend",
    sourceUrl: "https://resend.com/api-keys",
    environment:
      "Usa remitentes, webhooks y llaves separados por ambiente. El endpoint de envío debe ser HTTPS público fuera de LOCAL.",
    impact:
      "Habilita correos transaccionales, validación de webhooks y bajas con token firmado. No modifica plantillas ni consentimientos existentes.",
    warnings: [
      "El secreto de baja no es la llave API ni el secreto Svix: cumple una función independiente.",
      "Guardar o rotar no envía correos ni entrega eventos a Svix.",
    ],
  },
  dian: {
    title: "Proveedor autorizado DIAN · Facturación electrónica",
    credentials: [
      "Bearer del proveedor, URL base y los datos tributarios completos del emisor.",
      "ID y PIN del software registrado, prefijos y resolución con rango y vigencias.",
      "Certificado X.509 público del firmante en PEM; es obligatorio en PRD y no debes pegar una llave privada.",
    ],
    source:
      "Obtén el bearer y la URL con tu proveedor tecnológico autorizado. Copia NIT, dígito de verificación, software y resolución desde los registros DIAN del emisor. Selecciona el municipio oficial para completar los códigos y nombres DANE sin escribirlos manualmente.",
    sourceLabel: "Abrir portal de la DIAN",
    sourceUrl: "https://www.dian.gov.co/",
    environment:
      "La resolución, el emisor y el proveedor deben corresponder al ambiente. En PRD se exige un certificado RSA X.509 vigente, con firma digital y clave de al menos 2048 bits.",
    impact:
      "Habilita numeración, firma y transmisión de facturas y notas crédito. Las fechas y el rango autorizado limitan la emisión real.",
    warnings: [
      "La vigencia final no puede ser anterior al inicio ni a la fecha de resolución, y el rango final no puede ser menor que el inicial.",
      "Guardar o rotar no transmite un documento a la DIAN ni al proveedor.",
    ],
  },
  gemini: {
    title: "Gemini · Copiloto B2B sin PII",
    credentials: [
      "Llave API de Gemini de al menos 20 caracteres.",
      "Nombre exacto de un modelo habilitado y la base oficial https://generativelanguage.googleapis.com/v1beta/models.",
    ],
    source:
      "Crea la llave en Google AI Studio y confirma en la documentación de modelos que el nombre elegido esté habilitado para tu proyecto. No inventes aliases ni uses una URL de un intermediario.",
    sourceLabel: "Abrir llaves de Google AI Studio",
    sourceUrl: "https://aistudio.google.com/app/apikey",
    environment:
      "Usa proyectos y llaves separados por ambiente. La URL debe ser exactamente la base oficial de modelos, sin parámetros ni fragmentos.",
    impact:
      "Habilita sugerencias de prioridad y siguiente acción para B2B. El Copiloto recibe estados y agregados numéricos, nunca datos personales, notas ni identificadores de clientes.",
    warnings: [
      "Las sugerencias no cambian precios, oportunidades ni propuestas automáticamente.",
      "Guardar o rotar no ejecuta el modelo ni llama a Gemini.",
    ],
  },
  meta: {
    title: "Meta · Conversions API",
    credentials: [
      "ID numérico del píxel o conjunto de datos, de 5 a 32 dígitos.",
      "Token de acceso de un usuario de sistema autorizado para enviar eventos.",
      "Código de eventos de prueba opcional fuera de PRD; está prohibido en producción.",
    ],
    source:
      "En Events Manager, abre el conjunto de datos y su configuración de Conversions API para obtener el ID. Genera el token desde Business Manager con un usuario de sistema y los permisos empresariales aprobados. El código de prueba se obtiene en la pestaña de pruebas del mismo conjunto.",
    sourceLabel: "Abrir Events Manager de Meta",
    sourceUrl: "https://business.facebook.com/events_manager2",
    environment:
      "Aísla píxel, token y códigos por ambiente. Al cambiar el píxel o el código de prueba, los eventos pendientes exigen conciliación; PRD no admite código de prueba.",
    impact:
      "Habilita eventos Purchase derivados de pagos reales con consentimiento publicitario vigente. La revocación de consentimiento cancela envíos pendientes.",
    warnings: [
      "No uses tokens personales ni los copies en el nombre operativo.",
      "Guardar o rotar no envía eventos a Meta; los reintentos y descartes se autorizan después con MFA y evidencia.",
    ],
  },
  "mercado-libre": {
    title: "Mercado Libre · OAuth oficial",
    credentials: [
      "Client ID y Client Secret de una aplicación para MCO.",
      "La autorización se completa con la cuenta principal del vendedor, PKCE S256 y los alcances offline_access, read y write.",
    ],
    source:
      "Crea la aplicación en el portal de desarrolladores de Mercado Libre. Registra exactamente la URI de retorno mostrada en Canales de venta y realiza allí la conexión; no pegues access tokens ni refresh tokens en la bóveda general.",
    sourceLabel: "Abrir portal de desarrolladores de Mercado Libre",
    sourceUrl: "https://developers.mercadolibre.com/",
    environment:
      "La aplicación, el vendedor y la URI de retorno quedan ligados al ambiente. Cada reconexión requiere MFA reciente y una autorización OAuth nueva.",
    impact:
      "Habilita publicaciones, precios, pedidos y conciliación de Mercado Libre. Desvincular o reconectar se administra exclusivamente en Canales de venta.",
    warnings: [
      "No uses una cuenta de colaborador para autorizar la aplicación.",
      "La bóveda general no rota ni revoca manualmente credenciales OAuth vinculadas a una cuenta activa.",
    ],
  },
};

export function getIntegrationProviderGuide(
  provider: string,
): IntegrationProviderGuide | undefined {
  return Object.hasOwn(integrationProviderGuides, provider)
    ? integrationProviderGuides[provider as GuidedIntegrationProvider]
    : undefined;
}
