import { storeConfig } from "./store.config.js";

const effectiveDate = "2026-11-30";
const version = storeConfig.storefront.privacyPolicyVersion;
const law1480 = {
  label: "Ley 1480 de 2011 — Estatuto del Consumidor",
  href: "https://www.secretariasenado.gov.co/senado/basedoc/ley_1480_2011.html",
};
const law2439 = {
  label: "Ley 2439 de 2024 — protección del consumidor de comercio electrónico",
  href: "https://www.secretariasenado.gov.co/senado/basedoc/ley_2439_2024.html",
};
const law1581 = {
  label: "Ley 1581 de 2012 — protección de datos personales",
  href: "https://www.secretariasenado.gov.co/senado/basedoc/ley_1581_2012.html",
};
const law2300 = {
  label: "Ley 2300 de 2023 — canales y horarios de contacto al consumidor",
  href: "https://www.secretariasenado.gov.co/senado/basedoc/ley_2300_2023.html",
};
const sic = {
  label: "Superintendencia de Industria y Comercio",
  href: "https://www.sic.gov.co/",
};

function section(
  id: string,
  title: string,
  paragraphs: readonly string[],
  extras: {
    bullets?: readonly string[];
    links?: readonly { label: string; href: string }[];
  } = {},
) {
  return { id, title, paragraphs, ...extras };
}

export const legalConfig = {
  operator: {
    legalName: storeConfig.name,
    tradeName: storeConfig.name,
    countryCode: "CO",
    siteUrl: storeConfig.url,
    contactEmail: storeConfig.storefront.footer.supportEmail,
    privacyEmail: storeConfig.storefront.legalIdentity.privacyEmail,
    b2bEmail: storeConfig.storefront.legalIdentity.b2bEmail,
    ordersEmail: storeConfig.storefront.legalIdentity.ordersEmail,
    entityType: storeConfig.storefront.legalIdentity.entityType,
    city: storeConfig.storefront.legalIdentity.city,
    taxRegime: storeConfig.tax.regime,
  },
  documents: [
    {
      slug: "terminos-y-condiciones",
      title: "Términos y condiciones de compra",
      summary:
        "Reglas claras para comprar tecnología en Colombia (retail B2C y compras mayoristas B2B).",
      version,
      effectiveDate,
      sections: [
        section(
          "identificacion",
          "Identificación del proveedor y ámbito",
          [
            "{{titular_legal}} ({{tipo_persona}} · {{nit}} · domicilio y notificación en {{direccion_notificacion}}) opera el comercio electrónico disponible en {{sitio_url}} y comercializa productos nuevos de tecnología en Colombia.",
            "Estos términos regulan la navegación, el registro, las ofertas y las compras realizadas directamente en el sitio. Al enviar un pedido aceptas las condiciones informadas en esa transacción, sin que ello reduzca los derechos irrenunciables que te reconoce la ley colombiana.",
          ],
          { links: [law1480, law2439] },
        ),
        section("capacidad", "Capacidad y cuenta", [
          "Debes tener capacidad legal para contratar. Si una compra requiere autorización de padres, madres o representantes, esa autorización debe obtenerse antes de finalizarla.",
          "Tus credenciales son personales. Debes suministrar datos veraces, mantener actualizada tu información y avisarnos si detectas un acceso no autorizado. Podemos bloquear una cuenta ante fraude, suplantación o riesgo de seguridad, preservando las reclamaciones y obligaciones pendientes.",
        ]),
        section("ofertas", "Información y disponibilidad de ofertas", [
          "Cada ficha presenta las características, marca, autenticidad, garantía, variantes, precio y disponibilidad que constan en el catálogo al momento de la consulta. Las imágenes complementan, pero no sustituyen, la descripción y las especificaciones del producto.",
          "Las promociones indican su vigencia y condiciones. La disponibilidad se confirma durante el checkout mediante una nueva validación de inventario; un producto en el carrito no constituye una reserva definitiva.",
        ]),
        section("precios", "Precios, régimen tributario y medios de pago", [
          "Los precios se expresan en pesos colombianos (COP) y los valores monetarios se calculan en centavos enteros para evitar errores de redondeo. Antes de pagar verás el detalle de productos, descuentos, impuestos aplicables y costos de envío informados.",
          "Régimen tributario vigente: {{regimen_tributario}}. Mientras la operación se encuentre en régimen No Responsable de IVA, el comprobante emitido por tu compra es un recibo comercial no equivalente a factura electrónica de IVA; cuando aplique el régimen Responsable de IVA, se emitirá factura electrónica conforme a las reglas DIAN vigentes.",
          "Los pagos electrónicos se procesan mediante Wompi (tarjetas, PSE, Nequi, Bancolombia y Daviplata según disponibilidad visible en checkout). Cuando la modalidad Contraentrega (COD) se encuentre habilitada para tu destino, podrás pagar al recibir bajo las condiciones mostradas antes de confirmar. No almacenamos números completos de tarjetas en el sitio.",
        ]),
        section("formacion", "Formación y confirmación del pedido", [
          "Puedes revisar y corregir los datos antes de confirmar. La aceptación del pedido se produce cuando validamos pago (o confirmación operativa en COD), inventario y condiciones de la operación; cualquier imposibilidad se comunica con el detalle de la devolución o ajuste que corresponda.",
          "Conserva el comprobante de compra enviado desde {{correo_pedidos}} y el número de orden. Estos documentos permiten ejercer garantías, retracto, reversión del pago cuando proceda y solicitudes de posventa.",
        ]),
        section(
          "entrega",
          "Entrega y riesgo",
          [
            "Los despachos se realizan desde {{ciudad_domicilio}} con entrega propia modular en zonas habilitadas de Bogotá y cobertura nacional vía transportadoras aliadas (Aveonline). El plazo de entrega aceptado se informa antes de finalizar la transacción.",
            "Las reglas completas sobre despacho, cortes locales, retrasos, indisponibilidad y recogida están en la política de envíos y entregas.",
          ],
          { links: [{ label: "Envíos y entregas", href: "/legal/envios-y-entregas" }] },
        ),
        section(
          "b2b",
          "Compras mayoristas y corporativas (B2B) frente a consumidor final (B2C)",
          [
            "Las compras realizadas por personas naturales o jurídicas como destinatario final para necesidades personales, familiares o domésticas (B2C) gozan de todas las protecciones del Estatuto del Consumidor (Ley 1480 de 2011 y Ley 2439 de 2024), incluidos retracto, reversión del pago y garantía legal irrenunciable.",
            "Cuando una empresa o comerciante solicita propuestas mayoristas o corporativas a través del canal B2B (/empresas o {{correo_empresas}}) para reventa, dotación o integración directa a su actividad productiva (B2B), la relación se rige por el Código de Comercio, la propuesta comercial aceptada (precios sellados, vigencia, reserva y plazos pactados) y la garantía comercial aplicable.",
          ],
          { links: [{ label: "Portal de empresas y mayoristas", href: "/empresas" }] },
        ),
        section(
          "canales-externos",
          "Canales externos y portales de contacto",
          [
            "Cuando adquieras productos de {{razon_social}} a través de plataformas de intermediación o portales de contacto externos (como Mercado Libre Colombia), la compra se sujeta además a los flujos operativos, cobro y logística del portal correspondiente conforme a la Ley 2439 de 2024, sin menoscabo de la garantía legal que te corresponde.",
          ],
          { links: [law2439] },
        ),
        section(
          "derechos",
          "Retracto, devoluciones y garantías",
          [
            "Puedes ejercer los derechos de retracto, devolución, garantía y reversión del pago en los casos previstos por la normatividad vigente. Ninguna cláusula de este sitio limita una garantía legal ni te obliga a aceptar un saldo a favor en sustitución de un reembolso que legalmente corresponda.",
          ],
          {
            links: [
              { label: "Retracto y devoluciones", href: "/legal/retracto-y-devoluciones" },
              { label: "Garantías", href: "/legal/garantias" },
            ],
          },
        ),
        section("propiedad", "Propiedad intelectual y uso del sitio", [
          "El software, la identidad visual, los textos propios y la organización del sitio están protegidos por las normas aplicables. Las marcas de los fabricantes pertenecen a sus respectivos titulares y se utilizan para identificar productos y compatibilidades.",
          "No puedes interferir con controles de seguridad, extraer datos personales, automatizar accesos abusivos ni utilizar el sitio para fraude o infracción de derechos.",
        ]),
        section(
          "responsabilidad",
          "Responsabilidad y normas aplicables",
          [
            "Respondemos por las obligaciones legales y contractuales que nos corresponden. Ninguna exclusión se interpreta para excluir dolo, culpa grave, defectos de los productos o responsabilidades que la ley no permita limitar.",
            "Estos términos se rigen por la ley colombiana. Las autoridades y jueces competentes conservan sus atribuciones, y puedes acudir a la Superintendencia de Industria y Comercio para la protección de tus derechos.",
          ],
          { links: [sic] },
        ),
        section("contacto", "Contacto y actualizaciones", [
          "Para solicitudes sobre una compra escribe a {{correo}}, por WhatsApp al {{whatsapp}} o en horario {{horario}}; para solicitudes mayoristas escribe a {{correo_empresas}}. Indica tu número de orden cuando exista y evita enviar contraseñas, códigos OTP o datos completos de instrumentos de pago.",
          "Las modificaciones aplican a operaciones posteriores a su publicación, salvo que una norma exija efectos diferentes. La versión y fecha de entrada en vigor aparecen al inicio de este documento.",
        ]),
      ],
    },
    {
      slug: "privacidad",
      title: "Aviso de privacidad",
      summary: "Qué datos tratamos, para qué los usamos y cómo puedes ejercer tus derechos.",
      version,
      effectiveDate,
      sections: [
        section(
          "responsable",
          "Responsable del tratamiento",
          [
            "{{titular_legal}} ({{tipo_persona}} · {{nit}} · domicilio en {{direccion_notificacion}}) decide sobre las bases de datos asociadas con la operación de {{sitio_url}}. El canal exclusivo para consultas y reclamos de privacidad es {{correo_privacidad}}.",
            "Este aviso resume el tratamiento aplicado en el sitio. La política de tratamiento de datos personales desarrolla los principios, horarios de contacto comercial (Ley 2300 de 2023), procedimientos y condiciones aplicables.",
          ],
          {
            links: [
              law1581,
              law2300,
              {
                label: "Política de tratamiento de datos",
                href: "/legal/tratamiento-datos-personales",
              },
            ],
          },
        ),
        section(
          "datos",
          "Datos que podemos tratar",
          [
            "Tratamos los datos necesarios para autenticar tu cuenta, atender pedidos, procesar entregas y pagos, responder solicitudes, prevenir fraude y cumplir obligaciones legales.",
          ],
          {
            bullets: [
              "Identificación y contacto: nombre, correo, teléfono y datos de verificación cuando sean necesarios.",
              "Transacción y posventa: dirección de entrega DANE, productos, estado del pedido, comprobantes y comunicaciones.",
              "Seguridad técnica: registros de autenticación, factores MFA, eventos y señales necesarias para prevenir abuso.",
              "Preferencias y autorizaciones: consentimientos de cookies y comunicaciones, pruebas de aceptación y revocaciones.",
            ],
          },
        ),
        section(
          "finalidades",
          "Finalidades principales y canales comerciales",
          [
            "La finalidad determinante es operar la relación de consumo y mantener la seguridad del servicio. Las comunicaciones promocionales, boletines o usos no necesarios para ejecutar la compra requieren autorización previa y expresa, y respetan estrictamente los horarios y límites de frecuencia de la Ley 2300 de 2023.",
          ],
          {
            bullets: [
              "Crear y proteger tu cuenta y las sesiones administrativas.",
              "Gestionar pedidos, pagos, entregas en Bogotá y a nivel nacional, devoluciones, garantías y atención al consumidor.",
              "Cumplir deberes contables, tributarios, de protección al consumidor y prevención del fraude.",
              "Enviar comunicaciones comerciales o boletines (Club {{razon_social}}) únicamente por los canales que autorices, dentro de horarios legales (lunes a viernes de 7:00 a. m. a 7:00 p. m. y sábados de 8:00 a. m. a 3:00 p. m., sin domingos ni festivos) y con baja inmediata en un clic.",
              "Medir la atribución publicitaria mediante Meta Conversions API solo con autorización publicitaria explícita, usando identificadores seudonimizados y datos de compra, sin incluir dirección, documento, IP ni agente de navegador.",
            ],
          },
        ),
        section("derechos", "Tus derechos", [
          "Puedes conocer, actualizar, rectificar y solicitar la supresión de tus datos cuando proceda; consultar autorizaciones y usos; revocar consentimientos; presentar quejas ante la autoridad y ejercer los demás derechos previstos en la Ley 1581 de 2012 y sus normas complementarias.",
          "La revocatoria o supresión no aplica cuando existe un deber legal o contractual de conservación. En esos casos limitamos el uso a la finalidad que justifica conservar el dato.",
        ]),
        section("seguridad", "Seguridad, herramientas asistidas e IA sin PII", [
          "Aplicamos controles de acceso por roles, cifrado AES-256-GCM de credenciales, registros de seguridad, enmascaramiento de información y políticas de conservación diferenciadas. Ningún sistema es infalible, pero investigamos los incidentes y adoptamos medidas de contención y notificación conforme a su gravedad y a la normativa aplicable.",
          "Las herramientas de asistencia o copiloto utilizadas internamente operan bajo política estricta de cero PII: jamás transmitimos nombres, correos, teléfonos, direcciones, documentos ni datos financieros de clientes a proveedores externos de inteligencia artificial.",
        ]),
        section("terceros", "Encargados y transferencias", [
          "Podemos usar proveedores de infraestructura, autenticación, pagos (Wompi), almacenamiento (Cloudflare R2), correo transaccional (Resend, remitente {{correo_pedidos}}) y logística (Aveonline) bajo contratos y controles de confidencialidad y seguridad. Solo reciben la información necesaria para la función contratada.",
          "Cuando autorizas publicidad, Meta recibe mediante Conversions API hashes de identificadores de contacto, identificador seudonimizado de cliente y datos de la compra para atribución. Puedes revocar esta finalidad desde tu cuenta o las preferencias de cookies; la revocación cancela los envíos pendientes.",
          "Una transferencia o transmisión internacional se realiza con las garantías y el fundamento jurídico exigidos por la normativa colombiana. No vendemos tus datos personales.",
        ]),
        section("solicitudes", "Cómo ejercer tus derechos", [
          "Escribe a {{correo_privacidad}} con tu nombre, correo asociado, descripción de la solicitud y los soportes pertinentes. No incluyas contraseñas ni códigos de verificación. Podemos pedir información proporcionada para validar tu identidad antes de revelar o modificar datos.",
          "Las consultas se atienden en máximo diez días hábiles y los reclamos en máximo quince días hábiles, conforme a los artículos 14 y 15 de la Ley 1581 de 2012.",
        ]),
      ],
    },
    {
      slug: "tratamiento-datos-personales",
      title: "Política de tratamiento de datos personales",
      summary:
        "Política integral de autorización, contacto comercial Ley 2300, conservación, seguridad y derechos.",
      version,
      effectiveDate,
      sections: [
        section(
          "marco",
          "Marco y principios",
          [
            "Esta política implementa los principios de legalidad, finalidad, libertad, veracidad, transparencia, acceso restringido, seguridad y confidencialidad de la Ley 1581 de 2012, el Decreto 1377 de 2013 y la Ley 2300 de 2023. Tratamos únicamente datos adecuados, pertinentes y no excesivos frente a finalidades determinadas, explícitas y legítimas.",
          ],
          { links: [law1581, law2300] },
        ),
        section("responsable", "Responsable, encargados y titulares", [
          "{{titular_legal}} ({{tipo_persona}} · {{nit}} · {{dominio}} · notificación en {{direccion_notificacion}}) actúa como responsable frente a las bases de datos de clientes, usuarios y solicitudes. Los proveedores tecnológicos y operativos que tratan datos por cuenta nuestra actúan como encargados bajo instrucciones documentadas.",
          "La condición de titular corresponde a la persona natural a quien se refiere el dato. Las solicitudes de terceros exigen acreditar representación y alcance.",
        ]),
        section("autorizacion", "Autorización y excepciones", [
          "Solicitamos autorización previa, expresa e informada cuando la norma la exige y conservamos evidencia auditable de su otorgamiento, versión de política vigente ({{version_privacidad}}), alcance y revocación. La autorización no se obtiene mediante cláusulas ambiguas ni se condiciona una compra a finalidades publicitarias innecesarias.",
          "Algunos tratamientos pueden apoyarse en excepciones legales, como ejecutar un contrato, proteger un interés vital, cumplir una obligación jurídica o atender requerimientos de autoridades. En esos casos informamos la finalidad y limitamos el tratamiento a lo necesario.",
        ]),
        section(
          "finalidades",
          "Finalidades por contexto",
          [
            "Las finalidades se separan por contexto para impedir usos incompatibles con lo informado.",
          ],
          {
            bullets: [
              "Clientes: registro, autenticación, checkout, comprobantes o facturación, entrega, posventa, garantías y prevención del fraude.",
              "Empresas y B2B: atención de cotizaciones corporativas, listas mayoristas y propuestas comerciales mediante {{correo_empresas}}.",
              "Administradores: control de acceso, MFA, trazabilidad de acciones, seguridad y cumplimiento de funciones.",
              "Comunicaciones comerciales: envío de contenidos o promociones autorizados, sujetos a horarios y límites de frecuencia de la Ley 2300 de 2023, con baja en un clic.",
              "Publicidad opcional: atribución de compras mediante Meta Conversions API con hashes de contacto, identificador seudonimizado, contenidos y valor del pedido; nunca se envían dirección, documento, IP, agente de navegador ni identificadores sin autorización vigente.",
              "Seguridad y cumplimiento: detección de abuso, protección de cuentas, respaldo cifrado, conservación contable/tributaria y atención de autoridades.",
            ],
          },
        ),
        section(
          "ley-2300",
          "Canales, horarios y frecuencia de contacto comercial (Ley 2300 de 2023)",
          [
            "Todas las comunicaciones comerciales, publicitarias o de seguimiento promocional por correo electrónico, WhatsApp u otros canales autorizados respetan estrictamente la Ley 2300 de 2023.",
          ],
          {
            bullets: [
              "Horarios permitidos: lunes a viernes de 7:00 a. m. a 7:00 p. m. y sábados de 8:00 a. m. a 3:00 p. m. (hora oficial de Colombia). No realizamos contactos comerciales en domingos ni festivos, salvo autorización expresa e independiente del titular.",
              "Canales autorizados: solo te contactamos por los canales que hayas autorizado expresamente; aceptar mensajes comerciales nunca es condición para comprar.",
              "Frecuencia controlada: una vez establecido contacto comercial directo, no te contactamos mediante múltiples canales en la misma semana ni más de una vez en el mismo día.",
              "Baja inmediata: todo correo comercial incluye mecanismo ágil de cancelación de suscripción en un clic, y puedes revocar cualquier canal desde tu cuenta o escribiendo a {{correo_privacidad}}.",
            ],
          },
        ),
        section("sensibles", "Datos sensibles y menores", [
          "No solicitamos datos sensibles para vender productos ordinarios. Si una operación excepcional los requiriera, informaremos el carácter facultativo de la respuesta y aplicaremos protecciones reforzadas.",
          "El tratamiento de datos de niños, niñas y adolescentes debe respetar su interés superior y derechos fundamentales; se exige autorización válida y se limita la información a lo estrictamente necesario.",
        ]),
        section(
          "derechos",
          "Derechos del titular",
          [
            "La Ley 1581 reconoce derechos que puedes ejercer sin costo dentro de los cauces legales.",
          ],
          {
            bullets: [
              "Conocer, actualizar y rectificar datos frente a responsables y encargados.",
              "Solicitar prueba de la autorización y recibir información sobre el uso dado a los datos.",
              "Revocar la autorización y pedir supresión cuando no exista deber de conservación.",
              "Presentar quejas ante la Superintendencia de Industria y Comercio y ejercer acciones constitucionales.",
              "Acceder de forma gratuita a los datos cuyo tratamiento se realice por el responsable, en los términos legales.",
            ],
          },
        ),
        section("procedimiento", "Procedimiento de consultas y reclamos", [
          "Radica tu solicitud en {{correo_privacidad}}. Describe de forma clara si consultas, corriges, revocas o solicitas supresión e incluye soportes útiles. Verificaremos la identidad de manera proporcional antes de responder.",
          "Consultas (Art. 14 Ley 1581): se responden en un máximo de diez días hábiles; si no es posible atenderla en ese término, informamos los motivos y la nueva fecha, que no superará cinco días hábiles adicionales.",
          "Reclamos (Art. 15 Ley 1581): si el reclamo está incompleto, te requeriremos dentro de los cinco días hábiles siguientes para subsanarlo. El término máximo de atención es de quince días hábiles desde el día siguiente a la recepción completa, prorrogable de forma motivada hasta por ocho días hábiles adicionales.",
          "El responsable mantiene trazabilidad de recepción, respuesta, correcciones y bloqueos necesarios mientras se resuelve una controversia.",
        ]),
        section("retencion", "Conservación, supresión y anonimización", [
          "Definimos plazos según la finalidad y las obligaciones aplicables. Las cuentas inactivas, autorizaciones, pedidos, registros de seguridad y comprobantes pueden tener plazos diferentes.",
          "Al finalizar la conservación, el dato se elimina o anonimiza de manera que no pueda asociarse nuevamente a una persona. Si debe bloquearse por una controversia o requerimiento, se restringe su acceso y uso hasta que la causa termine.",
        ]),
        section("seguridad", "Medidas de seguridad y cero PII en IA", [
          "Usamos control de acceso por roles, autenticación multifactor administrativa, sesiones firmadas con expiración, aislamiento estricto de datos por defecto, bóveda cifrada AES-256-GCM de credenciales, minimización de datos, enmascaramiento de datos personales y registros de auditoría. Los respaldos se cifran con GPG AES-256 y su recuperación se verifica operativamente.",
          "Los accesos se limitan por necesidad de conocer y ninguna herramienta de inteligencia artificial recibe datos personales identificables (PII). Ante una vulneración evaluamos alcance, riesgo y obligaciones de reporte, contenemos el incidente y documentamos las acciones correctivas.",
        ]),
        section("vigencia", "Vigencia y cambios", [
          "Esta política rige desde la fecha indicada bajo la versión {{version_privacidad}}. Cambios sustanciales se publican y solicitan nueva autorización cuando corresponda. Una modificación no retrotrae derechos ya ejercidos ni justifica finalidades incompatibles con la autorización original.",
        ]),
      ],
    },
    {
      slug: "cookies",
      title: "Política de cookies y tecnologías similares",
      summary:
        "Inventario transparente de las cuatro categorías de cookies y gestión granular de tu consentimiento.",
      version,
      effectiveDate,
      sections: [
        section("definicion", "Qué son y cómo gestionamos tu consentimiento", [
          "Las cookies son pequeños identificadores que un sitio puede almacenar o leer en el navegador para conservar una sesión, proteger formularios o recordar tus elecciones. Aplicamos esta política en cumplimiento de la Ley 1581 de 2012 cuando cualquier tecnología pueda asociarse contigo o con tu dispositivo.",
          "Al ingresar a la tienda te mostramos un banner de preferencias que te permite aceptar solo las necesarias, personalizar cada categoría opcional o aceptar todas. Tu elección se guarda estampada con la versión vigente de esta política ({{version_privacidad}}) y registra evidencia auditable en base de datos sin datos personales directos (mediante hashes de red y agente).",
        ]),
        section(
          "uso",
          "Las cuatro categorías de cookies del sitio",
          [
            "Todas las categorías opcionales inician desactivadas por defecto (gate estricto) y solo se habilitan cuando otorgas tu autorización expresa.",
          ],
          {
            bullets: [
              "Necesarias (siempre activas): autenticación de cuenta y sesiones administrativas con cookies httpOnly, control de actividad/expiración con tokens firmados, continuidad del carrito activo, acceso temporal verificado de posventa invitada, protección anti-automatización (Cloudflare Turnstile) y almacenamiento de tu propia decisión de consentimiento de cookies.",
              "Funcionales (opcionales): recuerdan preferencias de interfaz y continuidad de experiencia no esenciales (como descarte de avisos informativos o preferencias de navegación).",
              "Analíticas (opcionales, desactivadas por defecto): medición first-party de rendimiento del embudo de compra (FunnelMetrics) para mejorar velocidad, búsqueda y usabilidad sin vender perfiles a terceros.",
              "Marketing (opcionales, desactivadas por defecto): habilitan señales de medición y atribución de campañas únicamente cuando las autorizas; rechazarlas jamás limita tu navegación ni tu compra.",
            ],
          },
        ),
        section("terceros", "Proveedores involucrados", [
          "Supabase Auth gestiona autenticación; Cloudflare Turnstile valida que los formularios no sean automatizados; Cloudflare R2 entrega activos multimedia; Wompi procesa pagos electrónicos bajo sus propios controles de seguridad.",
          "Meta Conversions API opera entre servidores únicamente cuando otorgas autorización publicitaria explícita, enviando solo hashes de contacto y datos de la compra descritos en el aviso de privacidad. Cuando actualizamos la versión de la política ({{version_privacidad}}), el sitio te solicita revisar y confirmar nuevamente tus preferencias.",
        ]),
        section("no-esenciales", "Revocación y ausencia de condicionamiento", [
          "Ni rechazar una cookie no esencial ni negar la autorización para Meta Conversions API impide realizar una compra. Nunca condicionamos el acceso al catálogo ni la finalización de un pedido a la aceptación de cookies opcionales (funcionales, analíticas o de marketing), y puedes cambiar o revocar tus preferencias en cualquier momento con efecto inmediato.",
        ]),
        section("control", "Cómo controlarlas o reabrir tus preferencias", [
          "Puedes modificar tu elección en cualquier momento desde el botón «Configurar cookies» disponible al final de esta página y en el pie de página de toda la tienda, o borrar/bloquear cookies desde la configuración de tu navegador. Bloquear las estrictamente necesarias puede impedir el inicio de sesión o la finalización segura de una compra.",
        ]),
        section("contacto", "Consultas", [
          "Para preguntas sobre cookies y tecnologías similares escribe a {{correo_privacidad}}. La versión publicada ({{version_privacidad}}) identifica la fecha desde la cual aplica.",
        ]),
      ],
    },
    {
      slug: "retracto-y-devoluciones",
      title: "Retracto, devoluciones y reversión del pago",
      summary:
        "Cómo ejercer el retracto dentro de cinco días hábiles, devolución en quince días y reversión Decreto 587.",
      version,
      effectiveDate,
      sections: [
        section(
          "alcance",
          "Qué es el retracto",
          [
            "En las compras de consumo (B2C) previstas por el artículo 47 del Estatuto del Consumidor puedes resolver el contrato sin justificar tu decisión, siempre que el producto y la operación sean elegibles. El retracto es distinto de la garantía y de la reversión del pago.",
          ],
          { links: [law1480, law2439] },
        ),
        section("plazo", "Plazo para ejercerlo", [
          "Para bienes, el término máximo es de cinco días hábiles contados desde la entrega. El cálculo excluye sábados, domingos y los dieciocho festivos oficiales colombianos; si la entrega ocurre en un día no hábil, el cómputo comienza con el siguiente día hábil.",
          "Conserva la evidencia de entrega y envía la comunicación a más tardar el día de vencimiento. Los plazos se calculan con la hora oficial de Colombia (Bogotá, UTC-5) para evitar diferencias de fecha del servidor.",
        ]),
        section("excepciones", "Excepciones legales", [
          "La ley excluye determinados bienes y contratos, entre otros los personalizados, los que por naturaleza no puedan devolverse o se deterioren rápidamente, perecederos y bienes de uso personal. Una etiqueta de excepción no permite desconocer garantías ni derechos por defectos, falta de conformidad o información engañosa.",
          "Cuando un producto esté marcado para revisión de excepción, analizaremos el caso y explicaremos la decisión sin convertir esa revisión en una negativa automática.",
        ]),
        section("solicitud", "Cómo solicitarlo", [
          "Escribe a {{correo}}, radica desde tu cuenta o contáctanos por WhatsApp ({{whatsapp}}) en horario {{horario}} dentro del plazo. Incluye número de orden, producto y cantidad que deseas devolver, motivo opcional, datos de contacto y evidencias del estado del bien. No envíes claves ni números completos de tarjetas.",
          "El retracto puede ser parcial por línea o cantidad cuando la orden contiene varios productos. Indicaremos los datos correctos y completos requeridos para la devolución y las opciones de reembolso de forma clara y específica.",
        ]),
        section("devolucion", "Condiciones y transporte", [
          "Debes devolver el producto por los medios indicados, en las mismas condiciones en que lo recibiste y con sus accesorios, manuales, empaques y elementos asociados, salvo que la ley o las circunstancias justifiquen otra actuación.",
          "Los costos de transporte y demás costos de la devolución por retracto son cubiertos por el consumidor conforme al artículo 47. Esta regla no se traslada a garantías, errores de despacho, productos defectuosos o casos donde la ley asigne el costo al proveedor.",
        ]),
        section("reembolso", "Reembolso máximo de quince días calendario", [
          "Conforme a la Ley 2439 de 2024 y la Sentencia C-192 de 2026, la devolución del dinero no excederá quince días calendario desde que ejerciste el retracto y cumpliste las obligaciones de suministrar los datos correctos y completos y devolver el producto en los términos aplicables. Todos los actores, incluida la entidad financiera y la pasarela, deben respetar ese término.",
          "El reembolso se aplica al instrumento o medio de pago correspondiente o al medio acordado de forma expresa. Puedes indicar tu preferencia entre las opciones informadas; no imponemos cupones ni saldos para sustituir un reembolso debido.",
        ]),
        section("reversion", "Reversión del pago (Art. 51 Ley 1480 y Decreto 587 de 2016)", [
          "La reversión procede en operaciones de comercio electrónico pagadas mediante instrumentos electrónicos (tarjetas de crédito, débito, PSE o billeteras electrónicas; no aplica para pagos en efectivo contraentrega) cuando exista fraude, operación no solicitada, producto no recibido, producto distinto o defectuoso, en los términos del artículo 51 de la Ley 1480 y el Decreto 587 de 2016.",
          "Debes presentar la queja ante {{razon_social}}, devolver el producto cuando corresponda y notificar al emisor del instrumento de pago dentro de los cinco días hábiles siguientes al hecho que habilita la reclamación. También procede reversión parcial respecto de los productos específicos afectados dentro de un pedido múltiple.",
        ]),
        section(
          "posventa",
          "Otros casos de posventa",
          [
            "Si el producto llegó dañado, incompleto, diferente o presenta fallas, utiliza también la política de garantías y el canal de PQR. Conservar el empaque y registrar evidencias ayuda, pero no puede exigirse una prueba imposible que desconozca un derecho legal.",
          ],
          {
            links: [
              { label: "Garantías", href: "/legal/garantias" },
              { label: "Peticiones, quejas y reclamos", href: "/legal/pqrs" },
            ],
          },
        ),
      ],
    },
    {
      slug: "garantias",
      title: "Garantías y soporte posventa",
      summary:
        "Garantía legal mínima de 12 meses en productos nuevos, Decreto 735 de 2013 y trazabilidad por serial.",
      version,
      effectiveDate,
      sections: [
        section("vigencia", "Garantía legal, plazo mínimo y garantía del fabricante", [
          "{{garantia}} En ausencia de un término superior indicado en la ficha del producto o por el fabricante, todo producto nuevo comercializado en {{razon_social}} cuenta con la garantía legal mínima de un (1) año (12 meses) contados desde la entrega, conforme a los artículos 7 y 8 de la Ley 1480 de 2011.",
          "La garantía cubre defectos de fabricación, idoneidad, calidad, seguridad y falta de conformidad. Si eventualmente se llegaran a ofrecer bienes usados o reacondicionados, dicha condición y su término de garantía se informarán de manera expresa y previa antes de la compra (o aplicará la presunción legal mínima de tres meses).",
        ]),
        section(
          "cobertura",
          "Qué revisamos y trazabilidad de tecnología",
          [
            "Verificamos el defecto reportado, la fecha de compra, la identidad del producto y su historial. Para equipos con número de serial (y, cuando eventualmente aplique a equipos terminales móviles, IMEI homologado ante la CRC y libre de reporte en lista negativa) contrastamos la unidad entregada con la orden y el registro de inventario.",
          ],
          {
            bullets: [
              "Fallas de funcionamiento en condiciones normales de uso.",
              "Diferencias frente a especificaciones o contenido anunciado.",
              "Accesorios o componentes faltantes asociados al producto.",
              "Problemas de autenticidad o compatibilidad expresamente garantizada.",
            ],
          },
        ),
        section("remedios", "Plazos de atención y remedios (Decreto 735 de 2013)", [
          "Conforme al Estatuto del Consumidor y el Decreto 735 de 2013, como regla general se realiza la reparación totalmente gratuita del bien dentro de un plazo máximo de treinta (30) días hábiles contados desde el día siguiente a la entrega del producto para revisión, junto con los gastos de transporte que correspondan por garantía.",
          "Si el bien no admite reparación o si se repite la falla, podrás elegir entre una nueva reparación, la devolución total o parcial del precio pagado o el cambio del bien por otro de la misma especie, similares características o especificaciones técnicas.",
        ]),
        section("exclusiones", "Exclusiones y valoración técnica", [
          "Daños por golpes, líquidos, fluctuaciones eléctricas fuera de especificación, modificaciones no autorizadas, uso contrario al manual o desgaste ordinario pueden quedar fuera de la garantía cuando sean la causa probada del defecto. Una exclusión requiere valoración técnica razonada y no se presume únicamente por presentar marcas de uso.",
          "La revisión técnica no suspende derechos legales ni impide que aportes pruebas o solicites una segunda evaluación cuando exista controversia.",
        ]),
        section("procedimiento", "Cómo reclamar", [
          "Escribe a {{correo}}, abre una solicitud desde tu cuenta o comunícate al {{whatsapp}} ({{horario}}) con número de orden, producto, serial (o IMEI cuando aplique), descripción de la falla y evidencias. Indica si el equipo contiene información sensible y realiza respaldos cuando sea posible; no envíes contraseñas.",
          "Te informaremos el procedimiento de entrega o recolección, el número de radicado y el diagnóstico técnico por escrito.",
        ]),
        section("datos", "Datos en equipos y accesorios", [
          "Antes de entregar un equipo para servicio, retira cuentas, tarjetas de memoria y accesorios que no deban revisarse, salvo que sean necesarios para reproducir la falla. Solicita instrucciones si desactivar una cuenta puede impedir el diagnóstico.",
          "El acceso a datos personales durante el soporte se limita a lo indispensable y queda sujeto a la política de tratamiento.",
        ]),
        section(
          "seguimiento",
          "Seguimiento y autoridad",
          [
            "Conserva el número de orden, comprobantes, comunicaciones y diagnósticos. Si la respuesta no es satisfactoria puedes presentar una reclamación y acudir a los mecanismos de protección al consumidor.",
          ],
          { links: [law1480, sic] },
        ),
      ],
    },
    {
      slug: "envios-y-entregas",
      title: "Política de envíos y entregas",
      summary:
        "Despacho desde Bogotá (entrega propia modular y Aveonline nacional), plazos, COD y derechos ante retrasos.",
      version,
      effectiveDate,
      sections: [
        section(
          "plazo",
          "Despacho desde Bogotá y plazo aceptado antes del pago",
          [
            "{{promesa_entrega}} ({{cobertura_dane}}). Todos los pedidos se despachan desde {{ciudad_domicilio}}. Antes de finalizar la transacción informamos el costo y plazo de entrega aplicable según destino DANE, inventario y modalidad elegida. Si no se establece un plazo específico, la entrega vence a más tardar {{plazo_entrega_dias}} días calendario desde el día siguiente a la comunicación del pedido.",
          ],
          { links: [law2439] },
        ),
        section("modalidades", "Entrega propia en Bogotá y envíos nacionales", [
          "Entrega local propia ({{razon_social}} en Bogotá D.C.): cuando la modalidad esté activa para tu localidad o zona de cobertura, el checkout muestra la tarifa aplicable, el umbral de envío gratis si existe, la hora de corte diaria y la ventana estimada de entrega (mismo día o siguiente día hábil).",
          "Envíos nacionales (Aveonline): para el resto de municipios de Colombia cubiertos por DIVIPOLA DANE, gestionamos el despacho con transportadoras aliadas con guía rastreable. Las compras bajo modalidad Contraentrega (COD), cuando esté habilitada, requieren disponibilidad en dirección para recibir y cancelar el valor exacto informado en el pedido.",
        ]),
        section("preparacion", "Preparación y disponibilidad", [
          "La preparación comienza después de la confirmación requerida de pago (o validación operativa en COD) e inventario. El stock vendible descuenta unidades comprometidas y stock de seguridad; la página de catálogo no garantiza que una unidad siga libre hasta completar el checkout.",
          "Si detectamos indisponibilidad, lo informamos sin demora. Una segunda fecha solo procede con tu aceptación; también puedes ejercer los derechos de terminación y devolución previstos por la ley.",
        ]),
        section("despacho", "Despacho y trazabilidad", [
          "Una orden puede dividirse en varios envíos o bultos cuando la logística y las ubicaciones de inventario lo exijan. Cada despacho conserva sus eventos y datos de seguimiento consultables en /rastrear o desde tu cuenta; no creamos guías ficticias ni marcamos productos como entregados sin evidencia operativa.",
          "Los tiempos del transportador se gestionan dentro del compromiso aceptado. Ante novedades de dirección o acceso, utiliza el canal de atención con el número de orden.",
        ]),
        section("recepcion", "Recepción y verificación", [
          "Quien recibe debe revisar el estado exterior del empaque y, cuando sea posible, el contenido. Registra inmediatamente daños, faltantes o diferencias y conserva fotografías, guías y empaques para facilitar la investigación.",
          "La ausencia de una anotación en la guía no elimina derechos por defectos, faltantes o falta de conformidad que se descubran después.",
        ]),
        section("retraso", "Retraso o indisponibilidad", [
          "Si la entrega supera el plazo pactado o el plazo legal aplicable, o el producto no está disponible, puedes terminar el contrato cuando proceda y obtener la devolución de las sumas pagadas sin retenciones indebidas.",
          "Para este supuesto, la devolución debe efectuarse en un máximo de quince días calendario. Te informaremos las opciones de pago para procesarla y conservaremos trazabilidad de la gestión.",
        ]),
        section("recogida", "Recogida en sede", [
          "Cuando la recogida en sede esté habilitada, informaremos punto de entrega, horario, identificación requerida y plazo para reclamar. Solo la persona autorizada en la orden o quien acredite la autorización podrá retirarla.",
        ]),
      ],
    },
    {
      slug: "pqrs",
      title: "Peticiones, quejas, reclamos y sugerencias",
      summary:
        "Canales oficiales, dirección de notificación, términos de respuesta y seguimiento de solicitudes.",
      version,
      effectiveDate,
      sections: [
        section("tipos", "Tipos de solicitud", [
          "Una petición busca información o una actuación; una queja expresa inconformidad con la conducta o el servicio; un reclamo solicita revisar una situación concreta relacionada con un producto, cobro o entrega; una sugerencia propone mejoras. Clasificarlas correctamente permite asignar el trámite adecuado sin restar derechos.",
        ]),
        section(
          "canales",
          "Canales de atención",
          [
            "El canal general de atención es {{correo}}, la atención por WhatsApp es {{whatsapp}} ({{horario}}), el canal corporativo B2B es {{correo_empresas}} y el canal de privacidad y datos personales es {{correo_privacidad}}. También puedes enviar comunicaciones físicas a {{direccion_notificacion}}.",
            "No debes enviar contraseñas, códigos OTP, números completos de tarjetas ni información que no sea necesaria para tramitar el caso.",
          ],
          { links: [sic] },
        ),
        section(
          "contenido",
          "Información para radicar",
          [
            "Describe los hechos, fecha, resultado esperado y datos de contacto. Si se relaciona con una compra incluye el número de orden, producto y cantidad; para garantías agrega serial (o IMEI cuando aplique) y evidencia de la falla; para privacidad identifica el derecho que deseas ejercer.",
          ],
          {
            bullets: [
              "Nombre y correo de contacto.",
              "Número de orden o referencia de la operación, si existe.",
              "Relato claro de hechos y solicitud concreta.",
              "Soportes pertinentes sin secretos de autenticación ni datos financieros completos.",
            ],
          },
        ),
        section("trazabilidad", "Constancia y seguimiento", [
          "Puedes radicar y hacer seguimiento con número de radicado desde tu cuenta (/mi-cuenta/soporte) o en el portal de seguimiento de pedido (/rastrear). Conserva el correo enviado, los anexos y las respuestas como constancia de la radicación.",
          "Las respuestas deben relacionar la solicitud y sus fundamentos. Si faltan datos, te indicaremos cuáles son necesarios sin convertir requisitos accesorios en una barrera para ejercer derechos.",
        ]),
        section("terminos", "Términos de respuesta", [
          "Las reclamaciones de consumo se responden dentro de los quince días hábiles previstos por el Estatuto del Consumidor. Las consultas y reclamos de datos personales siguen los términos especiales de diez y quince días hábiles, respectivamente, junto con sus reglas legales de subsanación y prórroga.",
          "Cuando otra norma especial establezca un término distinto, se aplica el correspondiente y se informa en la respuesta. La falta de respuesta no convalida la actuación ni te impide acudir a la autoridad competente.",
        ]),
        section(
          "autoridad",
          "Protección del consumidor",
          [
            "Puedes acudir a la Superintendencia de Industria y Comercio, a los jueces competentes y a los mecanismos constitucionales de protección de datos. El acceso a un canal interno no sustituye esos recursos ni exige agotarlos cuando la ley no lo requiere.",
          ],
          { links: [sic, law1480, law1581, law2300] },
        ),
      ],
    },
  ],
} as const;

export type LegalConfig = typeof legalConfig;
