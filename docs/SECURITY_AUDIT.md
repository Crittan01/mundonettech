# Auditoría Profunda de Seguridad — MundoNetTech

> Documento de hallazgos y remediación. Alcance original: commit `049d34c` (`develop`). Certificación independiente final de Kimi: commit `8e431d895c494c27076191418d2fb24de0d05de9` (`fix/security-audit-followup`). Las afirmaciones de seguridad se validan contra código y pruebas, no contra la documentación. Los estados son **Abierto**, **En corrección**, **Resuelto** o **Refutado con evidencia**.
>
> **Cierre certificado:** `MNT-SEC-001`..`012` y `MNT-QA-001` están `[x]` **Resueltos**. Kimi certificó de forma independiente `MNT-SEC-006` y `MNT-QA-001` sobre ese SHA mediante evidencias A/B de validación estricta Aveonline y aislamiento de credenciales Meta, y comprobó que los demás IDs no presentaban regresiones. Los bloqueos de infraestructura externa de la sección 6 permanecen pendientes antes de habilitar STG/PRD; el despliegue STG/PRD no está certificado.

## 1. Resumen ejecutivo

Se confirmaron **dos vulnerabilidades de severidad alta en lógica de negocio**:

1. **Envío gratuito por omisión de cotización** al confirmar un pedido a domicilio.
2. **Automatización ilimitada de checkout**, con reserva de inventario hasta por siete días mediante COD y envío de correos a identidades no verificadas.

También se identifican riesgos medios y bajos en exposición a terceros, rate limiting, integridad analítica, cotizaciones Aveonline, privilegios del runtime PostgreSQL, monitoreo, SSRF y autorización transaccional. Las condiciones de Cloudflare, red, TLS, Supabase PRD, Object Lock y alertas externas **no se pueden certificar desde este repositorio** y son bloqueos de salida, no vulnerabilidades que se deban inventar.

El proyecto tiene controles fuertes de MFA/RBAC/RLS, validación de pagos, manejo de dinero `BigInt`, idempotencia, uploads, cabeceras y pruebas de concurrencia. No se confirmó ejecución remota de código, inyección SQL, bypass de MFA ni IDOR directo en las rutas revisadas. Estos resultados positivos **no eliminan** los hallazgos de negocio: las suites actuales no ejercitan los escenarios abusivos descritos aquí.

**Cierre de auditoría:** `MNT-SEC-001`..`012` y `MNT-QA-001` quedan `[x]` certificados. La evidencia A/B final de `MNT-SEC-006` y `MNT-QA-001` y la comprobación de ausencia de regresiones se registran en las remediaciones y en la sección 7. Los bloqueos de infraestructura externa de la sección 6 permanecen pendientes y condicionan STG/PRD; este cierre no certifica su despliegue.

## 2. Método, evidencia y límites

Trabajo realizado:

- Revisión de rutas públicas y privadas, Server Actions, proxy, autenticación, MFA, sesiones, RBAC, servicios de cuenta/posventa, webhooks, Wompi, Aveonline, OAuth, uploads, exports, backups y CI.
- Revisión de migraciones y postura RLS/Data API, privilegios del cliente Prisma y validación de release.
- Búsqueda de XSS, sinks HTML, SQL dinámico, redirects, SSRF, exposición de secretos y logs sensibles.
- Revisión específica de los cambios recientes de checkout Wompi y cotización/envíos Aveonline, que no quedan cubiertos por una certificación anterior.
- Ejecución de guardas, build, pruebas unitarias/integrales, matriz RLS, OWASP y k6. El resultado E2E y los fallos de aislamiento se registran en la sección 7.

Límites:

- No se ejecutó pentesting activo contra `mundonettech.co`, STG, proveedores reales ni cargas reales de pago/guía. STG y PRD no estaban aprovisionados según `docs/STATE.md` y `docs/PLAN.md`.
- No se leyeron archivos `.env` ni secretos. La búsqueda estática inicial no equivalía a un escaneo completo; posteriormente Gitleaks `v8.30.1` se ejecutó en contenedor sobre el historial Git completo con `0` hallazgos y controles A/B de detección. Esto no sustituye la rotación ante una filtración posterior.
- La configuración de DNS, CDN/WAF, red de origen, Supabase PRD, IAM, buckets, schedulers y alertas externas requiere evidencia del proveedor.
- Los exploits de negocio se demuestran mediante la cadena exacta de código y escenarios reproducibles; no se crearon órdenes fraudulentas reales.

## 3. Hallazgos

### MNT-SEC-001 — Alta: omisión de cotización permite envío gratuito

**Estado:** [x] Resuelto · **Clase:** manipulación de precio / lógica de negocio.

**Evidencia**

- `apps/web/lib/actions/checkout.ts:505-539`: el token de ofertas solo se valida cuando `shippingOffersToken !== ""`.
- `apps/web/lib/actions/checkout.ts:577-592`: si no hay oferta verificada, `HOME_DELIVERY` se construye sin `quotedShipping`.
- `packages/db/src/order-service.ts:1525-1529`: sin cotización se usa `settings.standardShippingCents`.
- `config/store.config.ts:20-23`: la tarifa estándar actual es `"0"` y la reserva base es de 120 minutos.
- `packages/db/src/order-service.ts:979-982`: el preview público entrega un `reviewFingerprint` calculado con esa misma tarifa estándar.
- La interfaz exige seleccionar una oferta (`apps/web/components/orders/checkout-form.tsx:1065-1070`), pero esa restricción no existe en servidor.

**Escenario de abuso**

1. Crear un carrito válido y leer el `reviewFingerprint` del preview a domicilio.
2. Invocar `confirmCheckoutAction` con `shippingOffersToken=""`, identificadores nuevos y datos válidos.
3. La acción omite la verificación HMAC porque el campo está vacío; el dominio aplica la tarifa estándar gratuita y acepta el fingerprint del preview.
4. El pedido queda sellado con `shippingCents=0`, sin que exista una selección de transportadora ni una llamada a Aveonline.

**Impacto:** fraude directo de tarifa y reconciliación logística incorrecta. `BigInt`, los snapshots y el fingerprint preservan fielmente el precio incorrecto; no lo legitiman.

**Corrección requerida**

- Para `HOME_DELIVERY` no B2B, exigir una cotización válida, vigente y ligada a carrito, municipio, localidad, contenido y fingerprint. Rechazar el campo vacío antes de reservar stock o crear pagos.
- Distinguir explícitamente una tarifa estándar elegida por el negocio de la **ausencia** de cotización. Si se conserva fallback, debe ser una decisión de configuración probada, no el valor por omisión de una petición manipulada.
- Mantener las propuestas B2B congeladas; no forzarles la cotización viva.
- Idealmente, validar en dominio el identificador de una cotización sellada por servidor en vez de aceptar importes arbitrarios de una acción web.

**Pruebas de aceptación**

- Con transportadora paga configurada, omitir token devuelve error y no crea orden, reserva, intento de pago ni correo.
- Token inválido, alterado, vencido, de otro carrito/destino/contenido se rechaza.
- Una tarifa estándar explícitamente permitida funciona solo por su camino documentado; no por omisión.
- B2B conserva su flete congelado y los pedidos pagos seleccionan el importe exacto de la oferta.

**Remediación verificada**

- `apps/web/lib/actions/checkout.ts` y `apps/web/lib/shipping-offers.ts` exigen token HMAC v2 y selección antes de cualquier efecto, validan carrito, municipio, localidad, vigencia contra el reloj autoritativo de PostgreSQL (`getDatabaseClock`), `totalCents >= shippingCents`, `STANDARD_CARRIER_CODE` sin `codEligible` y coherencia de `codTerms.quoteId`, y comparan en tiempo constante (`timingSafeEqual`) el `reviewFingerprint` recibido contra el sellado dentro de la oferta (`codTerms.reviewFingerprint` en COD; `chosenOffer.reviewFingerprint` en prepago), impidiendo *cart-swap* sobre `own_carrier` gratuito o fletes Aveonline aunque el cliente recalcule la huella pública SHA-256.
- `quoteCheckoutShippingAction` solo emite oferta `STANDARD` cuando Aveonline no está configurado o ante error transitorio `NETWORK_UNCERTAIN` con `standardShippingCents > 0`; rechazos `REJECTED` de Aveonline, falta de cobertura o `standardShippingCents = 0` fallan cerrado sin emitir tarifa `$0`.
- `packages/db/src/order-service.ts` rechaza domicilio retail sin `quotedShipping` o `useConfiguredStandardShipping`, exige `codCollectionCents` en toda cotización COD `aveonline:*` y verifica `totalCents === quotedShipping.codCollectionCents` antes de tocar locks de cliente o secuencias de orden; B2B conserva el flete congelado de su propuesta y rechaza overrides.
- Los exploits 1A (*cart-swap* `own_carrier` 5×→1×), 1B/6A (expansión COD 1×→6× con huella pública recalculada, tanto por acción como invocación directa de dominio) y 1C (Aveonline `REJECTED` con estándar `$0`) fueron reproducidos en vivo contra PostgreSQL 17 y quedaron bloqueados con cero órdenes/reservas/pagos. Cobertura permanente en `tests/vitest/a2-checkout-payments.test.ts`, `tests/vitest/shipping-live-quoting.test.ts`, `tests/checkout-orders.test.mjs` y `tests/b2b.test.mjs`.

**Riesgo residual:** la tarifa estándar estimada solo conserva el camino prepagado explícitamente seleccionado; disponibilidad real del cotizador y evidencia de borde siguen siendo controles operativos, no motivos para omitir el token.

**Refutaciones que no serían válidas:** “la UI exige selección”, “el fingerprint está firmado”, “CORS lo impide”, “la tarifa estándar es gratuita” o “los montos son BigInt”. La excepción sería una decisión comercial explícita de envío gratuito, con configuración y prueba que demuestren que la omisión no selecciona esa excepción por defecto.

### MNT-SEC-002 — Alta: checkout automatizable agota stock y genera órdenes COD/correos falsos

**Estado:** [x] Resuelto · **Clase:** abuso de función, inventario y fraude operativo.

**Evidencia**

- `apps/web/lib/actions/checkout.ts:428-801`: `confirmCheckoutAction` no llama a `verifyTurnstileToken` ni a `consumeOperationRateLimit`. La cuota existente en `:895-903` corresponde únicamente a cotización de envío.
- `scripts/lib/security-surface-manifest.mjs:544-548`: el manifiesto solo exige `closedFormObject` a la confirmación; no exige anti-automatización.
- `packages/db/src/order-service.ts:1747-1775` y `:1904`: cada confirmación crea una orden y reserva inventario.
- `packages/integrations/src/payment-service.ts:265-267`: COD recibe por defecto siete días; `:399-407` amplía `reservationExpiresAt`.
- `config/store.config.ts:31`: COD está habilitado por defecto.
- `packages/integrations/src/domain-event-worker.ts:517-523`: cada `order.confirmed.v1` puede encolar un correo al email recibido, sin verificación previa de titularidad.
- `apps/web/lib/actions/cart.ts` tampoco aplica una cuota distribuida a la creación/mutación de carritos.

**Escenario de abuso**

Un script puede crear carritos invitados y confirmar pedidos con `submissionId` nuevos. No necesita cuenta, resolver CAPTCHA ni rotar IP. Puede reservar todo el stock disponible, crear órdenes COD con identidades ficticias, mantener la reserva siete días y hacer llegar confirmaciones a correos de terceros. La idempotencia solo protege repeticiones de la misma clave; no frena claves nuevas.

**Impacto:** denegación de inventario, contaminación operativa, riesgo de picking/envíos fraudulentos, costos de correo/proveedores y daño de reputación. Las pruebas de atomicidad no impiden que cada orden individual sea válida.

**Corrección requerida**

- Añadir Turnstile con acción propia `checkout_confirm` y cuotas distribuidas fail-closed antes de efectos, combinando IP verificada y sujetos estables (carrito/email/identidad según corresponda).
- Aplicar presupuesto de abuso a creación de carritos y confirmación, con `Retry-After` y telemetría sin PII.
- Añadir reglas específicas para COD: límites de órdenes abiertas, historial/confianza, revisión manual de riesgo y bloqueo de avance logístico automatizado para señales anómalas. No confiar solo en una lista de identidades bloqueadas.
- Revisar límites en acciones públicas afines, incluidas PQR y cotizaciones; `createSupportTicketAction` y `replySupportTicketAction` no tienen una cuota por cliente en su acción.
- Mantener replay idempotente: una repetición legítima no debe crear una segunda orden ni quedar bloqueada incorrectamente por la nueva defensa.

**Pruebas de aceptación**

- Múltiples confirmaciones con IDs nuevos desde el mismo sujeto se limitan antes de `OrderService.checkout` y no consumen stock.
- CAPTCHA inválido/ausente no ejecuta efectos; hostname/action incorrectos fallan cerrado.
- Las cuotas siguen siendo efectivas con múltiples procesos y IDs/carritos distintos.
- Un replay equivalente recupera la misma orden sin duplicar efectos.
- COD de riesgo no avanza automáticamente a picking/guía.

**Remediación verificada**

- `confirmCheckoutAction` exige Turnstile `checkout_confirm` y consume buckets PG17 `checkout.confirm.ip/cart/identity` antes de documentos, cotización, orden o pago. Carritos (con expiración validada contra reloj de BD en `apps/web/lib/cart.ts`), `quoteLocalDeliveryAction` (cuota IP previa a leer carrito), `quoteCheckoutShippingAction` y PQR (`createSupportTicketAction`/`replySupportTicketAction` probadas con `OperationRateLimitError` real) aplican presupuestos distribuidos con `retryAfterSeconds`; `OperationRateLimit` añade `SUBJECT` inmune a rotación de IP y `CHECKOUT_CONFIRM_*` no persiste tokens ni PII.
- El replay ya no confía en `OrderReceipt` perpetuo: `OrderService.hasActiveCheckoutReplay` exige una `IdempotencyKey` vigente (`expiresAt > CURRENT_TIMESTAMP`, `scope = 'checkout'`, `status = 'SUCCEEDED'`, `resultType = 'Order'`) ligada al `subjectHash` del carrito y al comprobante, y aun así aplica cuotas dedicadas (`checkout.confirm.replay.ip`: 20/900 s y `checkout.confirm.replay.subject`: 5/900 s) con `retryAfterSeconds` y `CHECKOUT_CONFIRM_RATE_LIMITED` antes de invocar `OrderService.checkout`. Si la clave venció o fue purgada, la petición recorre cuotas completas y Turnstile (exploit 2A reproducido y bloqueado en PG17).
- Las migraciones `58`–`59` y `packages/db/src/cod-risk.ts` limitan COD abierto por hashes HMAC de email/teléfono/documento bajo locks ordenados, con confianza derivada de entregas reconciliadas e historial negativo. El backfill `LEGACY` de la migración `59` cubre también órdenes COD ya selladas en alistamiento o envío (`OrderFulfillment`/`Shipment` fuera de `PENDING`/`CANCELLED`) aun tras expirar `reservationExpiresAt`, evitando bloquear despachos en tránsito. Exceso rechaza antes de reservar; riesgo alto queda `PENDING_REVIEW` sin extensión a siete días y `PaymentService.reviewCodRisk`, `/admin/pedidos/[id]`, alertas `payments.review` y `assertPaidOrder` bloquean fulfillment/picking/guía hasta `APPROVED`.
- Evidencia ejecutable: pruebas unitarias en `tests/vitest/a2-checkout-payments.test.ts` y `tests/vitest/a2-postsale-actions.test.ts`; integración PG17 (replays, expiración de `IdempotencyKey`, backfill `LEGACY`, concurrencia de admisión COD y buckets compartidos entre dos procesos Node) en `tests/checkout-orders.test.mjs`, `tests/payment-services.test.mjs`, `tests/a3-order-concurrency.test.mjs` y `tests/a2-admin-rate-limit.test.mjs`; y E2E real sobre standalone (`e2e/checkout-orders.spec.ts` verificando rechazo de Turnstile vacío y acción incorrecta contra `/siteverify` con 0 órdenes creadas, más `e2e/payment-providers.spec.ts` en verde tras aislar hooks en `e2e/checkout-turnstile.ts`).

- **Seguimiento `fix/security-audit-followup`:**
  - `packages/db/src/cod-risk.ts` elimina la confianza prestada exigiendo coincidencia estricta `AND` en `successfulOrderCount` sobre todas las dimensiones suministradas (`EMAIL`, `PHONE` y `DOCUMENT` cuando se envía; `codDocumentHash: null` cuando no).
  - `openOrderCount` incluye órdenes COD `CONFIRMED` impagas aunque `reservationExpiresAt` haya vencido si tienen avance logístico o conciliación activa (`fulfillmentStatus IN ('PARTIALLY_FULFILLED','FULFILLED')`, `fulfillments`/`shipments` fuera de `PENDING`/`CANCELLED`, bultos en envío activo o `codReconciliations` en `COLLECTED`/`REMITTED`/`DISCREPANCY`).
  - Las órdenes `LEGACY` sin hashes (`codRiskReason = 'LEGACY'`, `anonymizedAt IS NULL`) se enlazan bajo advisory locks `cod-legacy:<KIND>:<sha256>` y SQL parametrizado sobre snapshots normalizados de correo, teléfono E.164/CO y documento, sumando a `openOrderCount` y `negativeOrderCount` (nunca a `successfulOrderCount`); `OrderService` y `PaymentService` pasan `identitySnapshots` (y `excludeOrderId` en `PaymentService.start`).
  - `apps/web/lib/actions/checkout.ts` reordena la confirmación no-replay a `checkout.confirm.ip` → `verifyTurnstileToken` → `checkout.confirm.cart` + `checkout.confirm.identity`, de modo que tres CAPTCHAs inválidos no envenenan los buckets del carrito ni de un correo legítimo.
  - Pruebas de reproducción y regresión en `tests/vitest/a2-checkout-payments.test.ts` (`42/42`), `tests/payment-services.test.mjs` (`34/34`), `tests/checkout-orders.test.mjs` y `tests/a3-order-concurrency.test.mjs`.

**Riesgo residual:** las cuotas requieren IP de proxy verificada y origen no accesible directamente; NAT compartido puede producir falsos positivos que deben vigilarse sin desactivar defensas. Órdenes `LEGACY` anonimizadas no conservan snapshots para correlación. No se generaron correos, cobros ni guías reales.

**Refutaciones que no serían válidas:** “ya existe Turnstile en login”, “Origin está validado”, “la expiración libera stock”, “k6 pasa” o “PRD aún no está activa”. Origin no autentica a un script y la expiración no evita el abuso repetido.

### MNT-SEC-003 — Media: JavaScript de Wompi se ejecuta en una página con PII y token de recibo

**Estado:** [x] Resuelto · **Clase:** exposición a terceros / cadena de suministro.

**Evidencia**

- `apps/web/components/orders/wompi-widget-launcher.tsx:40` y `:80-108`: carga `https://checkout.wompi.co/widget.js` como script del documento, sin SRI ni aislamiento de origen.
- `apps/web/components/orders/receipt-payment-panel.tsx:150-155`: el widget se monta en el comprobante.
- `apps/web/app/(storefront)/recibo/[token]/page.tsx:496-519`: se entrega el payload al widget; `:521-547` muestra nombre, email, teléfono y dirección; `:645-685` incluye documentos fiscales.
- El token de 256 bits está en la propia URL del recibo y en `redirectUrl` (`apps/web/app/(storefront)/recibo/[token]/page.tsx:320-329`).
- `packages/integrations/src/wompi.ts:162-176` y `:227-245`: el checkout alojado incorpora datos de cliente como parámetros de query.
- `apps/web/proxy.ts:61-66`: se permite el script/origen Wompi y, además, `script-src` incluye `'unsafe-inline'`.

**Riesgo:** si el script/CDN de Wompi se ve comprometido, se ejecuta con privilegios del origen de la tienda y puede leer el DOM, el token y los datos del comprador, invocar acciones same-origin y exfiltrar por destinos permitidos. No se afirma que Wompi esté comprometido; el hallazgo es la amplitud innecesaria del contexto de ejecución. SRI sobre un widget mutable no es una solución suficiente ni necesariamente compatible con el proveedor.

**Corrección requerida**

- Preferir el checkout alojado o aislar el widget en un contexto de origen separado, sin DOM del recibo ni cookies de primera parte; validar estrictamente cualquier `postMessage`.
- Si el widget es indispensable, usar una ruta mínima sin PII/documentos, reducir datos precargados y superficie CSP. No cargar scripts de terceros en el recibo completo.
- Revisar la necesidad de incluir documento legal, teléfono y email en query strings del checkout alojado; minimizar datos y documentar el flujo al proveedor.

**Pruebas de aceptación:** el recibo con PII no carga JavaScript de terceros; cualquier alternativa conserva importe/referencia/ambiente verificados en servidor y no acepta mensajes de orígenes arbitrarios.

**Remediación verificada**

- `receipt-payment-panel.tsx` y `recibo/[token]/page.tsx` no importan el lanzador, consultan payload de widget ni reciben `customerData`; `wompi-widget-launcher.tsx` conserva únicamente el refresco de estado. `startReceiptPaymentAction`, `resumeWompiPaymentAction` y ambos caminos Wompi de `confirmCheckoutAction` (incluido replay) redirigen directamente a la URL alojada firmada devuelta por `PaymentService`.
- `packages/integrations/src/wompi.ts` elimina `createWidgetPayload` y todo `customer-data:*`; `payment-service.ts` deja de construir prefill desde snapshots y conserva validación de entorno, referencia, `BigInt`, moneda, expiración e idempotencia. `proxy.ts` retira Wompi de `script-src`, `connect-src` y `frame-src`.
- La reproducción inicial falló por la referencia a `WompiWidgetLauncher` y por los seis parámetros `customer-data:*`. Tras la auditoría independiente se añadió aserción explícita de ausencia de `wompi.co` en la CSP en `scripts/verify-web-security.mjs` (`pnpm test:owasp`) y recorrido E2E en vivo sobre `/recibo/[token]` en `e2e/payment-providers.spec.ts` (`4/4` en verde sobre standalone), verificando CSP sin `wompi.co`, cero solicitudes a `widget.js`, reanudación (`Continuar pago en Wompi`) redirigiendo a la URL alojada firmada sin `customer-data:*` ni PII, webhook inválido rechazado, válido procesado, replay sin segunda captura y revocación limpia de credenciales Wompi en `afterAll`.

**Riesgo residual:** fuera de loopback, `redirect-url` contiene la capability del recibo necesaria para regresar del proveedor; Wompi la recibe como parte del flujo alojado, sin ejecutar código en el origen de la tienda. No se contactó Wompi real en esta remediación. `'unsafe-inline'` permanece en el hallazgo independiente `MNT-SEC-009`.

### MNT-SEC-004 — Media: rate limiting incompleto en webhooks y APIs públicas

**Estado:** [x] Resuelto · **Clase:** agotamiento de recursos y diferencia documento-código.

**Evidencia**

- `apps/web/app/api/webhooks/wompi/route.ts:56-76`: no hay cuota antes de procesar. `WompiWebhookService.process` consulta el intento y resuelve/revela credenciales (`packages/integrations/src/wompi-webhook-service.ts:124-145`, `wompi-resolver.ts:24-43`) antes de poder aceptar la firma.
- `docs/SECURITY.md:181` afirma que Wompi aplica 20/min por IP antes de consultar BD, control que no existe en esa ruta. Las cuotas de `apps/web/lib/actions/payments.ts` corresponden a verificación desde recibo, no al webhook.
- `apps/web/app/api/webhooks/resend/route.ts` no aplica cuota. `packages/integrations/src/email-service.ts:1349-1358` puede revelar y probar varias credenciales por petición.
- Quick search, carrito y DANE usan contadores por proceso (`apps/web/app/api/catalog/quick-search/route.ts:25-51`, `apps/web/app/api/cart/summary/route.ts:11-37`, `apps/web/app/api/catalog/dane-municipalities/route.ts:10-39`), evadibles al escalar instancias. Los feeds no tienen cuota aplicativa.
- `quoteLocalDeliveryAction` no tiene la cuota que sí tiene `quoteCheckoutShippingAction`.

**Impacto:** consultas BD/descifrado y cómputo sin autenticación, costos y denegación de servicio. El límite global por proceso también permite que una instancia saturada rechaze clientes legítimos sin coordinación distribuida.

**Corrección requerida**

- Aplicar cuotas distribuidas tempranas, acotadas por operación e IP verificada, antes de BD/descifrado y antes de leer cuerpos costosos cuando sea viable.
- Exigir además límites de borde/WAF; no sustituir la corrección aplicativa por una futura regla Cloudflare.
- Revisar firma y deduplicación sin crear oráculos; registrar rechazos de forma sanitizada.
- Convertir límites de APIs públicas a una estrategia distribuida y añadir caché segura para respuestas públicas pesadas.

**Pruebas de aceptación:** ráfagas distribuidas entre procesos reciben 429 + `Retry-After`, no ejecutan BD/descifrado tras agotar la cuota, y los webhooks válidos mantienen firma/idempotencia.

**Remediación verificada**

- Los tres webhooks (`wompi`, `resend` y `mercado-libre`) consumen `webhooks.{wompi,resend,mercado-libre}.ip` `20/60 s` tras el rechazo barato de `Content-Type` y antes de query, cuerpo, BD, caché o descifrado. `GET/POST /api/wishlist` (`wishlist.list.ip` `120/60 s` y `wishlist.toggle` `60/60 s` antes de leer cuerpo), `POST /api/consent/cookies` (`cookie.consent.record` `30/60 s` antes de leer/parsear JSON, retirando ventanas `globalThis` que permitían DoS global en memoria), `GET /api/recibos/[token]/{descargar,documentos}` (`60/60 s` con `Retry-After` dinámico), quick search, DANE y feeds (`60/60 s`), y resumen de carrito (`120/60 s`) usan exclusivamente `consumeOperationRateLimit` con IP verificada, devolviendo `429` + `Retry-After` dinámico y `503` *fail-closed* ante indisponibilidad del limitador (también en `back-in-stock` y `newsletter/subscribe`, preservando el honeypot silencioso); `quoteLocalDeliveryAction` conserva su cuota IP/carrito de `MNT-SEC-002`.
- `searchQuickCatalog` añade `'use cache'` sobre la consulta normalizada ≤100 caracteres con tags de catálogo/inventario; DANE y ambos feeds conservan su caché de datos etiquetada. No se incluye IP, cookie ni sesión en claves ni se crea caché HTTP pública para respuestas dinámicas. El manifiesto de superficie (`guard:security-surface`) exige `consumeOperationRateLimit` en todos estos handlers (incluidos `webhooks/mercado-libre`, `GET /api/wishlist` y descargas de recibo).
- La auditoría independiente reprodujo en vivo contra standalone + PG17 las brechas residuales iniciales (webhook `mercado-libre` sin cuota, ventanas en memoria `globalThis` en `GET /api/wishlist` y `POST /api/consent/cookies` con DoS a IPs inocentes, y `Retry-After` ausente en `recibos/[token]/descargar`) y verificó su bloqueo definitivo: 20 admisiones + 20 `429` en `mercado-libre`, `6.251/6.251` llamadas PG17 en `wishlist` (`200` a IP inocente), `3.000/3.000` antes de parsear en `consent/cookies` (`202` a IP inocente), `Retry-After` dinámico en todos los `429` (incluido `receipt.download.ip`) y filas reales en `OperationRateLimit`. Cobertura permanente en `tests/vitest/mnt-security-scoped.test.ts`, `tests/vitest/a2-routes-events/webhooks.test.ts`, `tests/a2-routes-public/{catalog-engagement,cookie-consent,receipts,growth}.test.ts` y `tests/a2-admin-rate-limit.test.mjs`.

- **Seguimiento `fix/security-audit-followup`:**
  - `packages/integrations/src/guest-order-access-service.ts` elimina las dos lecturas previas a la cuota (`guestOrderChallenge.findUnique` y `orderReceipt.findFirst`) en `requestCode`, ejecutando `enforceIpRateLimit` antes de tocar BD (`0` lecturas con bucket agotado, manteniendo replay idempotente dentro de la transacción).
  - `apps/web/lib/actions/postsale.ts` aplica `consumeSupportIpRateLimit` antes de resolver sesión/pedido (`orderActor`) en `createSupportTicketAction` y `replySupportTicketAction`, conservando luego la cuota `.subject`.
  - `apps/web/app/api/catalog/back-in-stock/route.ts`, `apps/web/app/api/newsletter/subscribe/route.ts` y `apps/web/lib/actions/b2b-public.ts` consumen su cuota distribuida incluso en ramas honeypot (manteniendo respuesta silenciosa dentro de cuota y `429` cuando se agota).
  - `apps/web/app/api/consent/cookies/route.ts`, `apps/web/app/api/metrics/funnel/route.ts` y `apps/web/app/api/recibos/[token]/documentos/[kind]/[id]/route.ts` mueven `getDatabase()` dentro del bloque `try` que promete `503`.
  - Verificado con `pnpm guard:security-surface`, suites Vitest públicas/acciones y `tests/postsale-account.test.mjs` (`29/29`).

**Riesgo residual:** las cuotas dependen de IP de proxy verificada y de que el origen no sea accesible directamente; NAT compartido puede producir falsos positivos. La protección WAF/DDoS de borde sigue siendo evidencia de infraestructura obligatoria, no sustituida por estos buckets.

### MNT-SEC-005 — Media: telemetría pública permite contaminar analítica

**Estado:** [x] Resuelto · **Clase:** integridad de datos / escritura anónima.

**Evidencia**

- `apps/web/app/api/metrics/funnel/route.ts:15-32`: el cliente declara contadores y puede enviar hasta 2.000 unidades por petición.
- `:34-60`: la cuota es solo en memoria del proceso; `:125-127` exige Origin, que un script puede copiar.
- `:154-163`: los valores se escriben directamente en `DailyFunnelMetric` sin autenticación, firma o deduplicación de evento.

**Impacto:** inflación de vistas, carritos y checkouts, métricas de conversión inutilizables y escrituras innecesarias en PostgreSQL. No afecta el libro contable de pagos, pero sí la toma de decisiones y la confianza en la analítica.

**Corrección requerida**

- Derivar eventos críticos en servidor siempre que sea posible. No aceptar contadores agregados arbitrarios como hechos.
- Para telemetría cliente necesaria, usar eventos mínimos con identificador deduplicado, esquema estricto y cuota distribuida; documentar que siguen siendo no autoritativos.

**Pruebas de aceptación:** un cliente no puede enviar 2.000 conversiones ficticias ni multiplicar cuotas por instancia; las confirmaciones y pagos reales conservan su conteo exacto.

**Remediación verificada**

- La ruta elimina `recordPublicBatch` y los cuatro contadores arbitrarios. Solo acepta `{eventId, event}` estricto, UUID y uno de `page_view`/`product_view`/`cart_addition`/`checkout_start`, cuerpo ≤1 KiB y bucket PG17 `metrics.funnel.ip` 60/60 s antes de lectura. `FunnelMetrics` dejó de agregar cantidades y emite eventos unitarios con `crypto.randomUUID()` solo tras consentimiento.
- `FunnelService.recordPublicEvent` guarda key/subject/request únicamente como SHA-256 en `IdempotencyKey` (`public-funnel-event-v1`, siete días), con reloj PG17 y adquisición + incremento `BigInt` de una unidad + `completeIdempotencyKey` en la misma transacción. Replay sellado devuelve `replayed: true` sin sumar; mismo UUID con otro evento devuelve 409. Pedidos/pagos continúan derivados de `OrderService.checkout` y captura de pago.
- La reproducción inicial aceptó 2.000 unidades con 202 y rechazó el evento unitario. Después pasaron 13 pruebas de ruta, ocho de integración de operaciones/finanzas y los escenarios de checkout/captura: doce llamadas concurrentes del mismo evento sobre dos clientes produjeron una escritura y once replays, ocho claves conservaron solo hashes de 32 bytes, y `ordersConfirmed`/`ordersPaid` aumentaron exactamente uno tras sus replays. La E2E standalone comprueba 202 inicial y replay equivalente.

**Riesgo residual:** un cliente aún puede generar UUID nuevos dentro de la cuota o distribuir orígenes; por eso vistas/carritos/checkouts cliente se documentan como no autoritativos. La deduplicación dura siete días y una clave purgada puede aceptarse de nuevo; no se usa para contabilidad ni para los contadores autoritativos de pedido/pago.

### MNT-SEC-006 — Media: integridad incompleta de cotizaciones Aveonline

**Estado:** [x] Resuelto · **Clase:** precio y elegibilidad logística.

**A. La caché omite el valor declarado**

- `packages/integrations/src/aveonline-quoting.ts:136-157`: `valorDeclarado` forma parte de la petición al cotizador.
- `:294-308`: la clave de fallback incluye empresa, origen/destino, peso, dimensiones y COD, pero no `declaredValuePesos`.
- `packages/integrations/src/shipping-providers.ts:859-861` y `:908-910`: tras fallos se reutiliza esa tarifa como estimada.

Un carrito de mayor valor puede heredar una tarifa calculada para otro de menor valor con las mismas dimensiones/peso. La firma del token posterior certifica ese dato incorrecto; no lo corrige.

**B. COD no se cotiza ni se valida por transportadora**

- `apps/web/lib/actions/checkout.ts:987-995`: la cotización siempre solicita `cashOnDelivery: false`.
- `packages/integrations/src/aveonline-quoting.ts:201-211`: `codEligible` simplemente refleja ese booleano.
- `apps/web/lib/actions/checkout.ts:1025`: al construir la oferta se sobrescribe con `context.codEnabled`, por lo que toda transportadora aparece como elegible cuando COD global está activo.
- `apps/web/lib/actions/checkout.ts:657-661`: la confirmación confía en ese valor heredado.

**Impacto:** tarifas/seguros subestimados y selección de transportadoras que podrían no admitir COD o requerir otro precio. El comportamiento exacto de cada proveedor debe probarse en sandbox, pero la ausencia de validación está confirmada en código.

**Corrección requerida**

- Incluir todos los insumos que alteran tarifa en la clave, al menos valor declarado y modo COD; añadir prueba de colisión con distinto valor.
- Cotizar/verificar COD con el método real y conservar elegibilidad de cada respuesta; no inferirla del toggle global. Fallar cerrado cuando el proveedor no confirme cobertura o precio requerido.

**Pruebas de aceptación:** dos valores declarados distintos no comparten fallback; COD solo se ofrece con evidencia del proveedor y con importe exacto; las respuestas ambiguas no se convierten en elegibilidad afirmativa.

**Remediación verificada**

- `packages/integrations/src/aveonline-quoting.ts` y `shipping-providers.ts` incluyen valor declarado, modo, recaudo, mercancía y transportadora en la clave; todo fallback queda estimado y `codEligible=false`. COD exige importes `BigInt` en pesos enteros, mismo esquema de guía y evidencia estricta de `valorrecaudo` devuelto y exacto, valoración y cuadre; `quoteId` diferencia términos prepago/COD (`aveonline:<carrierId>:cod:<totalCents>`).
- `quoteCheckoutShippingAction` ya no sobrescribe con `context.codEnabled`: cotiza por transportadora hasta cuatro iteraciones y solo añade `codTerms` si converge `recaudo = mercancía + envío`. `verifyShippingOffersToken` valida `codTerms.quoteId === aveonline:<carrierId>:cod:<totalCents>`, `totalCents >= shippingCents` y prohíbe `codEligible` en `STANDARD_CARRIER_CODE`; `confirmCheckoutAction` compara `reviewFingerprint` contra `codTerms.reviewFingerprint` en tiempo constante y reenvía `codCollectionCents` a `OrderService.checkout`, que vuelve a exigir `codCollectionCents === totalCents` antes de crear la orden (bloqueando expansión de carrito 1×→6× incluso con huella pública recalculada). `Order.shippingCodEligible` impide cambios posteriores no sellados desde recibo.
- Verificado con pruebas unitarias (`tests/vitest/shipping-live-quoting.test.ts`, `tests/vitest/a2-checkout-payments.test.ts`), integración PG17 (`tests/checkout-orders.test.mjs`, `tests/payment-services.test.mjs`), prueba de exploit en vivo 1B/6A sobre PG17 y E2E Aveonline (`e2e/logistics-email-invoice.spec.ts` + `e2e/u3-logistics-poka-yoke.spec.ts`).

- **Seguimiento `fix/security-audit-followup`:**
  - `packages/integrations/src/shipping-providers.ts` sustituye el redondeo COD en `createLabel` por `codCentsToExactPesos` (rechaza centavos no enteros `% 100n !== 0n`), y `shipping-service.ts` asigna el recaudo COD entre envíos y bultos en unidades exactas de `100n` centavos sin deriva.
  - Migración `64` (`20261212020000_shipping_quote_origin_credential_binding`) añade `shippingOriginLocationId` y `shippingCredentialId` (FKs UUID e inmutables tras `PENDING` en `enforce_order_f3_4_snapshots()`); `OrderService.prepareShippingQuoteContext`/`checkout`, `verifyShippingOffersToken`, `ShippingService.quoteAveonlineRates`/`ensureFulfillments`/`labelRequest` y `syncOriginFromAveonlineAction` atan cotización, reserva de stock (`planStock`), credencial activa única y emisión de guía al mismo origen y credencial (fallando cerrado ante múltiples credenciales activas o cambio posterior).
  - `parseGuide` en `shipping-providers.ts` contrasta transportadora (`idtransportador`/`codeTransportador`/nombre canónico) y `valorrecaudo` exacto tanto en `createLabel` como en `findLabel` (`reconcileLabel`), rechazando sustituciones de transportadora o recaudos divergentes/omitidos.
  - `packages/integrations/src/shipping-shared.ts` exige cobertura exacta `capturedNetCents + openCodCents === order.totalCents` en `assertPaidOrder`, bloqueando efectos logísticos cuando un COD parcial (p. ej. `60.000` sobre `100.000`) no cubre el saldo total.
  - `apps/web/lib/actions/checkout.ts` acota el fan-out de cotización Aveonline (`≤ 8` ofertas, `≤ 6` transportadoras COD, `≤ 3` iteraciones y presupuesto global `≤ 12` recotizaciones COD → máximo `13` llamadas totales en vez de `101`); `parseAveonlineQuoteResponse` acota a `50` cotizaciones.
  - **Ronda 2 `fix/security-audit-followup` (rechazo Kimi):**
    - `parseGuide` (`shipping-providers.ts`) y `parseAveonlineQuoteResponse` (`aveonline-quoting.ts`) pasan a validación estricta *fail-closed*: exigen coherencia entre `idtransportador`/`codeTransportador` y el nombre canónico/alias de la transportadora, rechazan contradicciones (p. ej. ID Envía `29` + `SERVIENTREGA`), rechazan IDs desconocidos sin ID devuelto o sin nombre esperado (p. ej. `999999` + `OTRA`), rechazan filas duplicadas por transportadora, `contraentrega: true` o `valorrecaudo > 0` en prepago y discrepancias de `valoracion`.
    - Migración `66` (`20261212040000_aveonline_credential_version_origin_binding`) añade `IntegrationCredential.secretVersion` (monotónico en `rotate()`, no alterado en `reencryptWithActiveKey()`, bloqueando `rotate()`/`revoke()` mientras existan `ShipmentPackage` en `CLAIMED`/`RECONCILING`), `Order.shippingOriginMunicipalityCode` + `Order.shippingCredentialVersion` (inmutables en `enforce_order_f3_4_snapshots()`) y `ShipmentPackage.credentialVersion` + `credentialFingerprint` (sellados antes de `createLabel` y verificados *fail-closed* antes de `findLabel` en `reconcileLabel`, cerrando rotaciones in-place bajo el mismo UUID y mutaciones de municipio de origen).
    - `computePackedPackage` y `OrderService.prepareShippingQuoteContext` pasan `lineDeclaredValueCents` exacto por línea (`declaredValueCentsToAveonlinePesos`) para paridad exacta entre cotización y empaquetado (`1.000` unidades con descuento = `10.001` COP en ambas rutas, sin deriva de `10.000` por redondeo unitario).
    - `ShippingService.openAveonlineQuoteSession` impone un presupuesto estricto de **peticiones HTTP salientes** (`maxHttpRequests = 13`, contando `authenticateSession`, `cotizarDoble` y reintentos) y reutiliza un único token JWT durante toda la cotización.
  - **Ronda 3 `fix/security-audit-followup` (seguimiento Kimi sobre parser Aveonline):**
    - `parseAveonlineQuoteResponse` (`aveonline-quoting.ts`) y `parseGuide` (`shipping-providers.ts`) comparten ahora el mismo validador de alias escalares (`readConsistentAveonlineScalar` sobre `AVEONLINE_CARRIER_ID_KEYS = ["codTransportadora", "idtransportador", "codeTransportador"]` con `Object.hasOwn`), validador de alias de nombre (`resolveConsistentAveonlineCarrierName`), validador de alias de recaudo/valoración (`AVEONLINE_COD_AMOUNT_KEYS`, `AVEONLINE_DECLARED_VALUE_KEYS`) y coherencia de moneda `COP` (`readConsistentAveonlineCurrency`). El caso reproducido `codTransportadora=1009`, `idtransportador=1009`, `codeTransportador=29` falla cerrado con `INVALID_RESPONSE` y nunca alcanza el sello HMAC `offersToken` como `codEligible: true`.
    - Se reemplazan `isTruthyCodFlag` e `isGuideTruthyCodFlag` por `parseAveonlineCodFlag` *fail-closed*: admite solo ausencia (`undefined`/`null`), verdaderos documentados (`true`, `1`, `"1"`, `"true"`, `"si"`, `"sí"`) y falsos documentados (`false`, `0`, `"0"`, `"false"`, `"no"`), rechazando con `INVALID_RESPONSE` objetos (`{}`), arreglos, cadenas vacías y valores ambiguos/desconocidos (incluido `contraentrega: "yes"` y `contraentrega: {}`) en cotizaciones y guías prepago/COD.
  - Verificado con pruebas A/B en `tests/vitest/{shipping-live-quoting,logistics-email-invoice,a2-checkout-payments,corte3-cart-checkout-payments,aveonline-origin-sync-action}.test.ts`, `tests/payment-services.test.mjs`, `tests/shipping-services.test.mjs`, `tests/checkout-orders.test.mjs`, `tests/a3-shipping-concurrency.test.mjs` y `tests/database-security.test.mjs`.
  - **Dictamen independiente final (Kimi, `8e431d8`):** la cara A reprodujo la aceptación de aliases contradictorios (`codTransportadora=1009`, `idtransportador=1009`, `codeTransportador=29`) y de `contraentrega: "yes"`/`{}` como prepago; la cara B rechaza ambos casos con `INVALID_RESPONSE` en cotización y guía, sin emitir el sello HMAC de la oferta inválida. Las regresiones de checkout, pagos, envíos, concurrencia y base de datos permanecieron verdes: `MNT-SEC-006` queda `[x]` certificado.

**Riesgo residual:** no se contactó Aveonline real/sandbox. Antes de habilitar una cuenta o transportadora COD debe comprobarse que devuelve la evidencia exigida; si no, permanece no elegible por diseño. La caché estimada solo conserva disponibilidad prepagada, no certifica cobertura COD.

### MNT-SEC-007 — Media: no se certifica mínimo privilegio del runtime PostgreSQL

**Estado:** [x] Resuelto · **Clase:** brecha de control de autorización y despliegue.

**Evidencia**

- `apps/web/lib/db.ts:11-18`: Prisma se conecta directamente con `DATABASE_URL`.
- `apps/web/lib/env.ts:24-29`: solo exige esa variable en producción; el fallback `postgres` es local, pero el release no impide usar un superusuario remoto.
- `scripts/lib/release-readiness.mjs:124-171`: valida protocolo/host/TLS/marcadores, no rol, `rolsuper`, `rolbypassrls`, DDL ni privilegios sobre `auth`.
- Las migraciones protegen `anon`, `authenticated` y `service_role` (`packages/db/prisma/migrations/20261120155734_f0_3_foundation/migration.sql:843-905`), sin definir un rol aplicativo de mínimo privilegio.

**Precisión:** no se afirma que PRD use `postgres`; no estaba desplegada. La brecha confirmada es que el código y el gate no pueden demostrar lo contrario. RLS/Data API sí está verificado, pero un backend superusuario lo eludiría.

**Corrección requerida**

- Definir un rol runtime `NOSUPERUSER`, sin `CREATEDB`/`CREATEROLE`, con `LOGIN` únicamente para la identidad de conexión de la aplicación, grants mínimos necesarios y sin acceso administrativo a `auth` ni DDL. Los roles de agrupamiento de permisos deben ser `NOLOGIN`.
- Diseñar explícitamente cómo ese rol atraviesa RLS sin romper el modelo deny-by-default: políticas específicas para el runtime o `BYPASSRLS` limitado con grants mínimos, nunca superusuario implícito. Conservar PostgREST revocado.
- Añadir verificación en release de `current_user`, flags, membresías y privilegios reales, sin imprimir credenciales.

**Pruebas de aceptación:** las operaciones aplicativas necesarias funcionan con el rol; crear/modificar tablas, leer `auth.users`, alterar roles y acciones administrativas no autorizadas fallan; las 2.377 denegaciones actuales siguen verdes.

**Remediación verificada**

- Las migraciones `60`–`63` crean `app_runtime_grants` (`NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION`) y `app_runtime` como única identidad `LOGIN`, `INHERIT` y `BYPASSRLS` explícito, revocan `extensions`/`CREATE`/`TEMP ON DATABASE` (incluyendo `PUBLIC` y clones/DR/`provisionRuntimeRole` porque `CREATE DATABASE ... TEMPLATE` no copia `datacl`), fijan `SET search_path = pg_catalog, public, pg_temp` en todas las rutinas de `public` (bloqueando shadowing en `pg_temp` incluso si un rol tuviera `TEMP`), migran `OperationsService.synchronizeNotifications` a CTE materializado sin tabla temporal, migran `lifecycle-service`/`segmentation-service` a `sha256(convert_to(..., 'UTF8'))` y retiran `pg_net`. `verifyRuntimeRolePosture` y `verifySecurityPosture` validan flags, membresías, `TEMP`/`CREATE` en BD (rol runtime y `PUBLIC`), DML de las 137 tablas, `has_any_column_privilege(..., 'REFERENCES')` en las 137 tablas y escritura en `_prisma_migrations`, funciones individuales con `search_path=pg_catalog,public,pg_temp`, cero vistas/tablas foráneas públicas, cero ownership y cero acceso a `auth`, `extensions` o cualquier esquema no público; PostgREST y las 137 tablas deny-by-default no cambian.
- La configuración Prisma y de recuperación separa `DIRECT_URL` para migraciones/respaldos; `pnpm db:provision-runtime` fija contraseña y revoca `TEMP`/`CREATE` por conexión administrativa sin imprimir secretos. `release:verify` exige usuario runtime y migrador distinto por configuración y comprueba en vivo `current_user`, flags, membresías, ownership y ACL mediante `verifyRuntimeDatabasePrivileges`; `/api/health/ready` exige además identidad `app_runtime` no superusuario en `STG`/`PRD`.
- La auditoría independiente reprodujo una escalación completa `app_runtime → SUPERUSER` vía `TEMP ON DATABASE` (`pg_temp."Product"` + `refresh_product_search_vector`), ejecución bajo `postgres` vía `CREATE TEMP VIEW "Category"` + `Category_maintain_tree` y bypass `GRANT REFERENCES ("id") ON "Customer"`, además de los 4 bypasses previos (`_prisma_migrations`, `vault`, vista pública, `pg_net`). Todo quedó bloqueado y certificado en `tests/database-security.test.mjs`, `tests/mnt-security-runtime.test.mjs` (incluida ejecución real de `OperationsService.synchronizeNotifications` sin `TEMP`), Supabase local (`:54422`, `63` mig., `runtime_temp=false`, `public_temp=false`, `definer_without_pg_temp=0`) y las `2.377` denegaciones RLS/Data API.

- **Seguimiento `fix/security-audit-followup`:**
  - `packages/db/src/health-service.ts` y `apps/web/app/api/health/ready/route.ts` comparan `REQUIRED_SCHEMA_MIGRATIONS` (`65` migraciones en HEAD) vía `unnest(...)` y rechazan con `503` cualquier esquema atrasado (`appliedMigrations < 65` o `missingRequiredMigrations > 0`) o sin `revoke_postgrest_on_new_function`.
  - Migración `65` (`20261212030000_runtime_prisma_migrations_guard`) refuerza `enforce_rls_on_new_table()` para revocar `ALL` y `MAINTAIN` también al recrear `_prisma_migrations` bajo privilegios por defecto `ALL`, concediendo solo `SELECT` a `app_runtime_grants`; `verify-security-posture.ts` audita además `pg_default_acl`.
  - `scripts/lib/runtime-role.mjs` incorpora `reconcileRuntimeDatabasePosture(client)` (invocada en `provisionRuntimeRole` y en `scripts/dr-drill.mjs` tras `pg_restore --no-owner --no-privileges`), y `dr-drill.mjs` verifica las 65 migraciones, `verifyRuntimeRolePosture === []` y acceso operativo real como `SET LOCAL ROLE "app_runtime"` (`SELECT` en `"Order"` y `"_prisma_migrations"` exitosos; `TEMP`, `auth.users`, `INSERT` en `"_prisma_migrations"` y DDL bloqueados con `42501`).
  - `tests/mnt-security-runtime.test.mjs` reemplaza la prueba `pg_temp` por una demostración A/B real con todas las columnas leídas/escritas por `refresh_product_search_vector` (A-side vulnerable escala `app_runtime` a `rolsuper=true`; B-side productiva con `pg_temp` al final mantiene `rolsuper=false`) y verifica recreación de `_prisma_migrations` bajo `ALTER DEFAULT PRIVILEGES ... GRANT ALL`. `tests/recovery-health.test.mjs` (`11/11`) demuestra el fallo `42501` tras `--no-owner --no-privileges` y su recuperación completa tras `reconcileRuntimeDatabasePosture`.
  - **Ronda 2 `fix/security-audit-followup` (rechazo Kimi):**
    - `apps/web/app/api/health/ready/route.ts`, `packages/db/src/health-service.ts` y `scripts/dr-drill.mjs` exigen el conjunto exacto de `66` migraciones (`appliedMigrations === requiredMigrations.length && missingRequiredMigrations === 0 && unexpectedMigrations === 0 && unfinishedMigrations === 0`), devolviendo `503` / `CRITICAL` / `DR_MIGRATIONS_INVALID` ante migraciones extra, desconocidas o duplicadas.
    - `packages/db/src/runtime-privileges.ts` detecta `WITH GRANT OPTION` en BD, esquemas, tablas, columnas, secuencias, funciones y tipos (vía `has_*_privilege(..., '... WITH GRANT OPTION')` y `aclexplode(...) WHERE is_grantable`), audita `pg_default_acl` global (`defaclnamespace = 0`) y por esquema mediante `LEFT JOIN pg_namespace` (incluyendo `is_grantable`), y exige ambos event triggers (`enforce_rls_on_new_table` y `revoke_postgrest_on_new_function` en modo `'O'`). `packages/db/src/verify-security-posture.ts` aplica igualmente `LEFT JOIN pg_namespace` e `is_grantable` sobre `pg_default_acl`, y normaliza casts `ARRAY[...::character varying]::text[]` en roundtrip `pg_dump`/`pg_restore`.
    - `scripts/lib/recovery-evidence.mjs` exige `revoke_postgrest_on_new_function` en `sourceSchemaEvidence`; `scripts/lib/runtime-role.mjs` crea roles base PostgREST (`anon`/`authenticated`/`service_role`) si faltan en un clúster vacío, usa `REVOKE ... CASCADE` y limpia `ALTER DEFAULT PRIVILEGES` globales y de `public`; `scripts/dr-drill.mjs` ejecuta `verifySecurityPosture` completo y la sonda viva de no-redelegación `GRANT SELECT ON public."Order" TO anon` bajo `app_runtime`.
    - Verificado con pruebas A/B reales en `tests/a2-routes-public/seo-feeds-health.test.ts` (`33/33`), `tests/mnt-security-runtime.test.mjs` (`7/7`: redelegación A/B `WITH GRANT OPTION`, `ALTER DEFAULT PRIVILEGES` global y drop de `revoke_postgrest_on_new_function`), `tests/database-security.test.mjs` (`26/26`) y `tests/recovery-health.test.mjs` (`12/12`: incluyendo restauración DR real sobre un segundo clúster PostgreSQL 17 vacío en `:54427` sin roles preexistentes).

**Riesgo residual:** `BYPASSRLS` es una decisión explícita porque no existen políticas para el backend; una credencial runtime comprometida conserva acceso a los datos aplicativos permitidos. Deben protegerse la URL, el origen y la identidad migradora, ejecutar `pnpm db:provision-runtime` tras cualquier restauración `--no-owner --no-privileges` (documentado en Runbook 5) y repetir la verificación real en cada STG/PRD. El fallback `postgres` queda limitado al desarrollo local y no supera el release. Supabase puede asignar al migrador `postgres`/`supabase_admin` una membresía con `ADMIN OPTION`; se admite solo por su privilegio previo y cualquier otro miembro falla la postura.

### MNT-SEC-008 — Media: eventos de ataque sin canal de alerta y webhooks rechazados sin traza prometida

**Estado:** [x] Resuelto · **Clase:** detección y respuesta.

**Evidencia**

- `docs/OBSERVABILITY.md:23-30` describe persistencia interna y panel; no hay integración aplicativa de Sentry/PagerDuty/Slack ni pipeline externo equivalente en los manifiestos de la app. Las referencias Sentry del lockfile son transitivas de herramientas, no una instrumentación de la tienda.
- `docs/OBSERVABILITY.md:44-47` indica revisar `SecurityEvent` para firmas rechazadas. Ninguna ruta `api/webhooks/*` llama a `recordSecurityEvent`; en Wompi, un checksum inválido se rechaza antes de `apply`, por lo que tampoco crea el `PaymentWebhookEvent` correspondiente.
- No se verificó una compuerta que demuestre alerta externa ante picos 401/403/500 o fallos repetidos de firma.

**Impacto:** ataques de fuerza bruta/webhook y errores pueden pasar desapercibidos hasta que un operador revise el panel o los logs del hosting.

**Corrección requerida**

- Registrar rechazos de firma con códigos cerrados y metadatos redactados antes de respuestas 4xx, evitando payloads, tokens y PII.
- Implementar exportación centralizada y alertas accionables para picos de rechazos, errores, cuotas y anomalías de pago; incluir runbook y destino on-call.
- Probar que una alerta llega realmente al canal y que no transporta secretos ni datos personales.

**Remediación verificada**

- Wompi (incluidos ambiente divergente, propiedades obligatorias no firmadas y resolución fallida de `credentialId` antes de verificar firma), Resend/Svix (incluyendo ausencia de credenciales activas) y Mercado Libre (sobre de firma previo a BD y todo rechazo `401`, tanto `INVALID_SIGNATURE` como `INVALID_INPUT` o vendedor no autenticado) clasifican `INVALID_SIGNATURE` y esperan `recordSecurityEvent` antes de responder 400/401, con eventos cerrados `WEBHOOK_{WOMPI,RESEND,MERCADO_LIBRE}_SIGNATURE_REJECTED` y metadatos `{provider, reason}`. Webhooks y los cinco schedulers `/api/jobs/*` registran `401` (`SCHEDULER_AUTH_FAILED`), cuotas (`*_RATE_LIMITED`) y errores `500` (`APPLICATION_ERROR`) con fallback HMAC si faltan cabeceras de proxy; conflictos autenticados y validaciones JSON ordinarias no se etiquetan como ataques de firma. `/admin/auditoria?tab=eventos` (`audit:read`) expone globalmente `SecurityEvent` en `es-CO` con ocurrencias y metadatos redactados, sin PII ni hashes (WCAG 2.1 AA y `0` overflow en `375`/`1440 px`).
- `SecurityAlertService` evalúa ventanas cerradas de cinco minutos con catch-up de 24 h y suma `occurrences` monotónico para no perder ráfagas: 5 firmas inválidas, 10 fallos de autenticación (incluyendo `SCHEDULER_AUTH_FAILED`), 20 límites de cuota o 3 errores `500` de webhooks/schedulers; también exporta anomalías `payments.review`/`payments.partial-review` abiertas. Cada regla/ventana se inserta con `ON CONFLICT` en `DomainOutbox` como `security.alert.dispatch.v1`, sin PII ni metadatos crudos.
- `getSecurityAlertChannel` valida la URL en origen mediante `validateSecurityAlertChannelUrl` y `domainEventWorker` aísla errores de configuración del canal de alertas para no detener el resto del outbox. `SecurityAlertDispatcher` entrega JSON HTTPS firmado HMAC-SHA256 con timestamp, `Idempotency-Key`, `alertId` estable y `redirect: "error"`. `scripts/lib/release-readiness.mjs` clasifica IPs por bytes con paridad exacta frente a `integration-utils.ts` (bloqueando `192.88.99.0/24`, `2001:db8::/32`, `fec0::/10`, `::ffff:0:0/96`, etc.), exige `RELEASE_ALERT_CHANNEL_VERIFIED`, envía una sonda `CHANNEL_PROBE` real y reencola dead-letters con auditoría `SECURITY_ALERT_RECOVERY_QUEUED`.
- La auditoría independiente reprodujo 3 evasiones adicionales en standalone (Wompi `?credentialId=<random-uuid>`, Mercado Libre `topic` no soportado `401`, Resend con `0` credenciales `401`) y la deriva de `release-readiness.mjs`; tras la corrección, las 3 evasiones registraron `6/6` eventos en vivo sobre standalone (`:4110`, `app_runtime`) y las suites `mnt-security-008`, `release-readiness` y `mnt-security-alerts` pasaron al 100 %.

- **Seguimiento `fix/security-audit-followup`:**
  - `apps/web/app/api/webhooks/mercado-libre/route.ts` separa `INVALID_INPUT` de `INVALID_SIGNATURE`, devolviendo `400` sin emitir `WEBHOOK_MERCADO_LIBRE_SIGNATURE_REJECTED` ante JSON malformado o payload inválido previo a validar HMAC.
  - `packages/integrations/src/svix.ts` clasifica secretos almacenados malformados como `EmailProviderError("INVALID_CREDENTIAL")` y `packages/integrations/src/email-service.ts` separa `this.credentials()` de `verifySvixWebhook()`, relanzando de inmediato `EmailValidationError("INVALID_INPUT")` una vez autenticado el HMAC para que un segundo secreto Resend no sobrescriba el resultado con `INVALID_SIGNATURE` ni dispare alertas falsas.
  - `apps/web/lib/security/scheduler-events.ts` y `webhook-events.ts` aceptan `PrismaClient | (() => PrismaClient)` y resuelven `getDatabase()` dentro de su `try/catch`; los cinco schedulers `/api/jobs/*` (incluido el bloque `finally` de `domain-events`) y los tres webhooks pasan `getDatabase` de forma diferida para aislar fallos de inicialización del cliente BD.
  - **Ronda 2 `fix/security-audit-followup` (rechazo Kimi):** `packages/integrations/src/email-service.ts` separa `operationalError` de `signatureFailure` en `processWebhook`: si ninguna credencial verifica el HMAC y al menos una credencial activa falla operativamente (JSON corrupto, descifrado de bóveda o `svixSecret` malformado, o tope de listado `100`), relanza el error operativo (`EmailProviderError: INVALID_CREDENTIAL` / error de bóveda → HTTP `500` + `APPLICATION_ERROR`, sin `WEBHOOK_RESEND_SIGNATURE_REJECTED`), sin impedir que otra credencial sana coincidente procese el webhook ni suprimir `INVALID_SIGNATURE` (`401` + evento de firma) cuando todas las credenciales activas están sanas y ninguna coincide. `packages/integrations/src/svix.ts` valida base64/base64url estricto antes de decodificar `svixSecret`.
  - Verificado con pruebas A/B en ambos órdenes en `tests/vitest/mnt-security-008.test.ts` (`16/16`), `tests/vitest/a2-routes-events/{webhooks,jobs,signatures,svix-replay,email-template-idempotency}.test.ts`, `tests/mnt-security-alerts.test.mjs` y `tests/channel-orders.test.mjs`.

**Riesgo residual:** se probó un receptor HTTP local real, no un proveedor on-call comercial. STG/PRD deben configurar un receptor HTTPS compatible, comprobar la sonda y confirmar recepción humana antes de `RELEASE_ALERT_CHANNEL_VERIFIED=YES`. El receptor debe deduplicar por `alertId`; la disponibilidad de los schedulers y del canal sigue siendo un control operativo. Una anomalía persistente puede generar un recordatorio por ventana. El catch-up cubre 24 h; una interrupción mayor exige revisar los eventos históricos manualmente.

### MNT-SEC-009 — Media/baja: CSP permite scripts inline y el nonce no participa en la política

**Estado:** [x] Resuelto · **Clase:** defensa en profundidad XSS / cadena de suministro.

**Evidencia**

- `apps/web/proxy.ts:59-76`: `script-src 'self' 'unsafe-inline'` más Cloudflare y Wompi.
- `apps/web/proxy.ts:187` genera un nonce y `:284` lo envía como `x-nonce`, pero la CSP no contiene ningún `nonce-<valor>`.
- `apps/web/components/auth/turnstile-field.tsx:91-97`: el atributo nonce del script no compensa su ausencia en la directiva.

**Riesgo:** una futura inyección HTML tendrá menos contención. El único sink `dangerouslySetInnerHTML` encontrado fue JSON-LD, correctamente escapado por `serializeJsonLd`; no se afirma un XSS actual.

**Corrección requerida**

- Evaluar nonce/hash con la compatibilidad real de Next 16 + Cache Components/PPR sobre standalone. No añadir `strict-dynamic` a ciegas: la documentación actual advierte incompatibilidad.
- Si no puede eliminarse `'unsafe-inline'`, documentar el riesgo aceptado y reducir terceros y sinks, manteniendo pruebas de inyección. SRI solo para recursos versionados/estables; no romper Turnstile/Wompi con un hash inválido.

**Remediación verificada**

- La documentación instalada de Next 16 (`content-security-policy.md`, líneas 179–197 y 385–415) confirma que el nonce exige renderizado dinámico y es incompatible con PPR. Por eso `apps/web/proxy.ts` emite nonce CSPRNG por request en rutas sensibles dinámicas (auth, admin, cuenta, carrito/checkout, recibos, propuestas y seguimiento), retira `'unsafe-inline'` allí y nunca añade `'strict-dynamic'`. Los headers de request se reconstruyen, se elimina cualquier `x-nonce` del cliente y se propaga nonce+CSP también en rewrites anticipados.
- PPR y documentos estáticos de error conservan una excepción inline explícita; no se cambió `cacheComponents` ni se degradó rendimiento. Turnstile conserva su nonce y Wompi sigue fuera de `script-src`, `connect-src` y `frame-src`. JSON-LD continúa limitado a `serializeJsonLd`, sin nuevos sinks.
- Verificación independiente en vivo sobre standalone (`:4110`, `app_runtime`, `21` rutas con sesiones `SUPERADMIN` `aal2`, cliente y anónima): 100 % de los `<script>` ejecutables en todas las rutas dinámicas coinciden con el nonce rotado por petición (`0` ausentes, `0` discordantes, cabecera atacante `x-nonce` nunca reflejada), y `pnpm test:owasp` pasa en verde.

**Riesgo residual:** una futura inyección HTML en contenido PPR/estático aún encuentra `'unsafe-inline'`; es la excepción aceptada por compatibilidad documentada, no una afirmación de eliminación total de XSS. Las rutas dinámicas sensibles sí bloquean ese payload sin nonce. Cloudflare sigue siendo el único origen de script de terceros.

### MNT-SEC-010 — Baja: validación SSRF no resuelve ni fija direcciones IP

**Estado:** [x] Resuelto · **Clase:** SSRF por DNS/rebinding desde credenciales administrativas.

**Evidencia**

- `packages/integrations/src/integration-utils.ts:124-187` bloquea literales privados y `:189-216` valida HTTPS, pero no resuelve DNS.
- `packages/integrations/src/integration-http.ts:42-46` ejecuta `fetch` normal sin dispatcher/lookup que restrinja la IP conectada.
- URLs administrables usan ese validador, por ejemplo `packages/integrations/src/resend.ts:94` y `shipping-providers.ts:364-419`.

**Alcance:** requiere un actor con permiso administrativo de integraciones o una credencial ya manipulada. No es un SSRF anónimo. Un hostname público que resuelva a loopback, RFC1918, link-local o metadata puede saltarse la validación lexical.

**Corrección requerida**

- Preferir allowlists de hosts oficiales en STG/PRD.
- Si se permiten hosts personalizados, validar todas las IPs en el momento de conexión con un lookup seguro, cubriendo rebinding, IPv6, NAT64 y redes especiales; conservar TLS/SNI y `redirect: "error"`.
- Probar hostname → IP privada, cambio DNS entre resoluciones y respuestas redirigidas.

**Remediación verificada**

- `packages/integrations/src/integration-http.ts` incorpora `undici@7.30.5` como dependencia directa y un dispatcher por petición. `createPinnedLookup` valida todas las direcciones devueltas (máximo 32) en el momento de conectar, bloquea resultados vacíos/mixtos, IPv4 privada, loopback, CGNAT, link-local, metadata, benchmarks/documentación, `192.88.99.0/24`, IPv6 ULA/link-local/site-local (`fec0::/10`), multicast, IPv4-mapeado, IPv4-traducido (`::ffff:0:0/96`), NAT64, 6to4/Teredo, `3fff::/20` y `5f00::/16`. La conexión usa exactamente la lista validada; TLS/SNI conserva el hostname y `redirect: "error"` se mantiene. Los errores `UNSAFE_ADDRESS` se propagan por `cause` sin revelar host/IP.
- `integration-utils.ts` clasifica direcciones por bytes y `isExplicitLoopbackHostname` garantiza que incluso con `allowLoopback: true` en `LOCAL`, un hostname público que resuelva a `127.0.0.1`/`::1` sea rechazado con `UNSAFE_ADDRESS`. Resend exige `api.resend.com` y Aveonline `app.aveonline.co` fuera de `LOCAL` sin puertos no estándar ni query strings en endpoints de envío/auth/guías (`allowQuery: false`; `lookupUrl` conserva `{requestKey}`); DIAN (`allowQuery: false`) y alertas comparten el pinning.
- La auditoría independiente reprodujo bypasses iniciales en `fec0::1`, `::ffff:0:127.0.0.1`, hostname público → loopback en `LOCAL` y puertos/queries en Resend/Aveonline; tras la corrección, `tests/vitest/mnt-security-010.test.ts` pasa `26/26` y la verificación en vivo contra servidor HTTP real (`127.0.0.1:54427`, `globalThis.fetch`) confirma `0` hits en todos los casos bloqueados.

**Riesgo residual:** la allowlist no sustituye la protección de red de salida ni valida la identidad de proveedores personalizados más allá de TLS. Deben vigilarse cambios de endpoints oficiales y conservar origen/control de egreso. La protección cubre el transporte `fetchWithLimit`; otro cliente HTTP nuevo debe adoptar la misma primitiva.

### MNT-SEC-011 — Baja: nuevas mutaciones logísticas no revalidan actor dentro de transacción

**Estado:** [x] Resuelto · **Clase:** TOCTOU de autorización / regresión del invariante.

**Evidencia**

- `apps/web/lib/actions/admin-logistics.ts:78-97`: `authorize` valida sesión + MFA antes de la operación.
- `:596-622` (actualización de origen), `:721-749` (sincronización Aveonline) y `:790-858` (configuración de transportadoras) escriben directamente en transacciones sin `assertAdminActorInTransaction`, `FOR SHARE` ni servicio equivalente.
- `docs/SECURITY.md:180` afirma que las mutaciones sensibles revalidan actor dentro de transacción.

**Impacto:** una suspensión/cambio de rol entre el preflight y el commit puede aplicarse. La ventana es corta y requiere una sesión administrativa válida inicialmente, por eso la severidad es baja.

**Corrección requerida:** revalidar actor y permiso con lock dentro de cada transacción antes de escribir, idealmente mediante un servicio de dominio compartido. Añadir pruebas de suspensión, borrado y downgrade entre preflight y commit.

**Remediación verificada**

- `apps/web/lib/actions/admin-logistics.ts` invoca `assertAdminActorInTransaction` al inicio de las tres transacciones señaladas: actualización manual de origen, sincronización Aveonline y configuración de transportadoras (`mutateShippingConfig`, que cubre sus cuatro acciones). La primitiva consulta `AdminUser FOR SHARE`, exige `ACTIVE`, `deletedAt IS NULL` y `fulfillment:write`; la configuración además revalida `canManageDeliveryZones` antes de `pg_advisory_xact_lock('store-settings-default')`, respetando el orden canónico de locks y cerrando el downgrade a `FULFILLMENT`. Los rechazos ocurren antes de escrituras o `AdminActionLog`.
- Verificado de forma independiente: todas las transacciones directas de `apps/web/lib/actions/` y servicios logísticos revalidan actor; `tests/vitest/a2-admin-action-persistence.test.ts` (`mnt-security-011-cases.ts`) pasa `17/17` sobre PG17 real (suspensión, borrado lógico, downgrade y seis carreras concurrentes) y `aveonline-origin-sync-action.test.ts` pasa `6/6`.

**Riesgo residual:** si la suspensión se confirma después de la revalidación bloqueada, la mutación se linealiza antes de la suspensión; si ya ganó la carrera, se rechaza. El MFA se valida en el preflight como antes y no se retiene una transacción durante HTTP de Aveonline.

### MNT-SEC-012 — Baja: huecos de higiene de entrada y cadena de suministro

**Estado:** [x] Resuelto.

- `apps/web/lib/actions/b2b-public.ts:230` y `:307` usan `Object.fromEntries(formData)` y esquemas no estrictos, en vez de `closedFormObject`; duplicados/campos desconocidos no se rechazan de forma homogénea. `verifyWompiPaymentAction` (`apps/web/lib/actions/payments.ts:330-338`) tampoco cierra el formulario. No se demostró escalación por esta vía, pero contradice el invariante de entrada y debe unificarse.
- `.gitleaks.toml` existe, pero `.github/workflows/ci.yml` no ejecuta Gitleaks ni otra herramienta de secretos. No se certificó el historial completo.
- La auditoría completa reportó `minimatch@11.0.9` (GHSA-3924-r96c-gp9w) en herramientas de desarrollo; actualizar a `>=11.0.10`. `pnpm audit:dependencies` no encontró vulnerabilidades productivas altas/críticas.
- Las acciones GitHub están fijadas por SHA, pero las imágenes de contenedor usan tags (`postgres:17.12-alpine`, `grafana/k6:1.3.0`) sin digest.

**Corrección requerida:** cerrar formularios, añadir escaneo de secretos en PR y periódico con allowlist revisada, actualizar la dependencia y fijar imágenes por digest. No borrar fixtures de prueba para simular que el escaneo pasa.

**Remediación verificada**

- `b2b-public.ts` aplica `closedFormObject` y esquemas `.strict()` en captura/aceptación antes de Turnstile, cuotas o checkout (honeypot incluido); `verifyWompiPaymentAction` cierra `token/externalId` antes de IP, BD o proveedor; y `admin-redirects.ts` cierra sus cuatro acciones con `closedFormObject`, eliminando el 100 % de usos de `Object.fromEntries(formData)` en `apps/web/lib/actions/`. Se conserva el replay idempotente B2B/Wompi y las pruebas negativas (`a2-customer-public-actions`, `a2-checkout-payments`, `a2-admin-actions`, `tests/b2b.test.mjs`) pasan al 100 %.
- CI añade `secret-scan` con permisos mínimos explícitos (`permissions: contents: read, pull-requests: read` — requerido por `gitleaks/gitleaks-action@e0c47f4f8be36e29cdc102c57e68cb5cbf0e8d1e` v3.0.0 para `GET /pulls/{n}/commits`), `GITLEAKS_VERSION: "8.30.1"`, `GITLEAKS_ENABLE_UPLOAD_ARTIFACT: "false"`, `fetch-depth: 0`, historial completo en PR (`gitleaks git`) y ejecución semanal dentro de `verify`. `.gitleaks.toml` usa `[[allowlists]]` con `targetRules = ["generic-api-key", "jwt"]` y `condition = "AND"` acotado a fixtures.
- `minimatch` quedó en `11.0.12` mediante override (`>=11.0.10`), sin `11.0.9`; `pnpm audit --audit-level=low` devuelve cero vulnerabilidades. PostgreSQL `17.12-alpine` y k6 `1.3.0` fijan tag + digest `@sha256:` en CI, integración, recuperación y k6. `tests/vitest/mnt-security-012-supply-chain.test.ts` pasa `5/5` y `tests/foundation.test.mjs` `21/21`.

- **Seguimiento `fix/security-audit-followup`:**
  - `.gitleaks.toml` elimina la exención de archivo completo sobre `.env.example`, retira todo `regexTarget = "line"` y reemplaza prefijos no anclados por allowlists estrictas con `regexTarget = "secret"`, `condition = "AND"` y expresiones ancladas `^...$`: `.env.example` admite solo placeholders `^REPLACE_WITH_[A-Z0-9_]+$` bajo `generic-api-key`; Turnstile admite solo las llaves documentadas de prueba bajo `generic-api-key`; y la regla `jwt` queda aislada al único JWT RFC 7519 de `tests/auth-security.test.mjs`.
  - Verificación real con `ghcr.io/gitleaks/gitleaks:v8.30.1`: los cuatro JWT sintéticos (control, `.env.example`, línea Turnstile y fixture en `tests/`) pasan de `1/4` (configuración anterior) a **`4/4` detectados**, mientras el escaneo completo de historial Git (`gitleaks git .`) devuelve **`0` hallazgos**.
  - Los digests de contenedor en `.github/workflows/ci.yml`, `scripts/lib/postgres-test-harness.mjs`, `scripts/lib/recovery-process.mjs`, `scripts/run-integration-tests.mjs`, `scripts/test-k6.mjs` y `docs/OPERATIONS.md` se actualizan a los índices OCI multi-arquitectura verificados con `podman manifest inspect`: `postgres:17.12-alpine@sha256:526f86d93c6ea08fd3f1fe5605650cacc781b2c6013169a0ad8f42c7d3d84f32` y `grafana/k6:1.3.0@sha256:3ddc8b1a33a2c3d8edc6e99b6a762ae36cba08788463458f5e6a7703e14eb77d`.
  - **Ronda 2 `fix/security-audit-followup` (rechazo Kimi):** `.github/workflows/ci.yml` elimina el `if: github.event_name == 'pull_request'` del paso CLI de Gitleaks para ejecutar `test ! -e .gitleaksignore` y `gitleaks git --config .gitleaks.toml --ignore-gitleaks-allow --redact --verbose .` en **todos** los eventos (`pull_request`, `push`, `schedule`); `scripts/check-git-hygiene.mjs` prohíbe `.gitleaksignore` y directivas inline de omisión `gitleaks:allow` en archivos rastreados fuera de `docs/`. Demostrado A/B con `ghcr.io/gitleaks/gitleaks:v8.30.1` sobre 5 JWT sintéticos (incluyendo `// gitleaks:allow`): `4/5` sin bandera vs. **`5/5` detectados** con `--ignore-gitleaks-allow`, `0` falsos positivos sobre fixtures permitidos y `0` filtraciones en los `166` commits del historial. Cubierto en `tests/vitest/mnt-security-012-supply-chain.test.ts` (`6/6`).

**Riesgo residual:** repositorios bajo una organización requieren `GITLEAKS_LICENSE`; la certificación final exige observar `secret-scan` y `verify` en verde en GitHub Actions en el PR. El escaneo no reemplaza rotación si un secreto se filtra después.

### MNT-QA-001 — Baja: aislamiento deficiente de la compuerta E2E

**Estado:** [x] Resuelto · **Clase:** integridad de pruebas, no vulnerabilidad productiva confirmada.

La ejecución completa reveló tres fallos con solo dos causas, cuyas trazas descartan una brecha de seguridad en el comportamiento revisado:

- `e2e/logistics-email-invoice.spec.ts:115` y `e2e/u4-governance-poka-yoke.spec.ts:157`: ambos casos esperan el botón **Conectar Gemini**, pero la base compartida ya contiene una credencial Gemini creada por una prueba anterior. La captura de Playwright muestra **Conectado** y **Rotar secretos**. Los fixtures no restablecen credenciales antes de esa expectativa.
- `e2e/logistics-email-invoice.spec.ts:485` y `:653-656`: el selector `/Sincronizar desde Aveonline.*MAIN/i` coincide con `MAIN` y con otra bodega cuyo código empieza por `MAIN`, creada por otro escenario. Playwright falla por `strict mode violation` antes de ejecutar la reconciliación; no hay evidencia de doble cobro ni de error de conciliación en este fallo.

**Impacto:** una compuerta de seguridad roja por fixtures dependientes del orden, con falsos negativos y riesgo de que alguien elimine afirmaciones útiles o modifique el producto por una expectativa inválida.

**Corrección requerida:** aislar credenciales/ubicaciones creadas por pruebas sin borrar datos canónicos, usar selectores acotados como `data-testid="logistics-origin-MAIN"` y hacer cada expectativa independiente del orden/shard. No omitir tests, relajar RBAC/MFA ni alterar el comportamiento productivo para satisfacer supuestos inválidos. Repetir la E2E completa y los shards de CI.

**Remediación verificada**

- La E2E completa previa reprodujo los tres fallos: dos esperas de `Conectar Gemini` y `strict mode violation` entre `MAIN` y `MAIN-7A8792F9`. Se identificó `e2e/b2b-channel.spec.ts` como productor de la credencial Gemini sin revocación y `seedInventoryFixture` en canales como productor de la bodega `MAIN-*`.
- B2B registra el UUID Gemini y lo revoca por ID/proveedor/ambiente en `afterAll`. Logística registra y revoca solo sus UUID Resend/DIAN/Aveonline, deja de revocar globalmente Aveonline, guarda/restaura dirección+DANE+teléfono de `MAIN`, usa `logistics-origin-MAIN` con el nombre exacto `Sincronizar desde Aveonline para MAIN` y valida Aveonline en `integration-status-aveonline` (`Sin configurar` + `Conectar Aveonline`, eliminando el selector muerto). `e2e/payment-providers.spec.ts` revoca sus credenciales Wompi propias en `afterAll`, y `e2e/admin-operations.spec.ts` invalida `catalog:inventory` tras sembrar `StockLevel` directo en BD. Las expectativas Gemini quedan dentro de `integration-status-gemini` y exigen `Sin configurar`.
- La auditoría independiente detectó además dos regresiones reales bajo ejecución compartida: (1) desbordamiento horizontal `385 > 375 px` en `/admin/auditoria` al quedar en página 1 el código no mapeado `STOCK_LOCATION_ORIGIN_SYNCED_AVEONLINE`, resuelto mapeando el 100 % de acciones/entidades faltantes en `governance-validation.ts` y aplicando `min-w-0` + `wrap-anywhere` en `AdminDataTable` y `AuditLogTable`; y (2) pérdida intermitente de entradas en formularios rápidos (causa del reintento previo en shard 3) por cierre obsoleto en `onBlur` de `DurationInput` y `StrictIntegerInput`, corregida leyendo `event.currentTarget.value` en `numeric-inputs.tsx`.
- La secuencia compartida `b2b-channel + channel-accounts + logistics-email-invoice + u4-governance` pasó **13/13** en `1.4m` (`0` overflow en `375/1440 px`), la secuencia de 6 specs con `payment-providers` y `admin-operations` pasó **18/18**, `u4-growth-poka-yoke` pasó `3/3` repeticiones, `--shard=3/4` pasó **47/47** y los 4 shards de CI validan la matriz completa sin relajar afirmaciones de seguridad.

- **Seguimiento `fix/security-audit-followup`:**
  - `apps/web/components/admin/ui/admin-tabs.tsx` añade `useHydrated()` (`data-hydrated`, `disabled={!hydrated && !active}` para conservar foco accesible en el tab activo y evitar `scrollable-region-focusable`, y habilitación inmediata de foco en `focusAndSelect`) eliminando clics perdidos previos a la hidratación en la pestaña **Medios** y el resto de pestañas `/admin`. Asimismo, `apps/web/components/orders/checkout-form.tsx` guarda `#saved-address-selector` con `disabled={!hydrated || pending}` y `data-hydrated` (verificado en `tests/vitest/u5-checkout-forms.test.ts` y `e2e/ux-navigation-a11y.spec.ts --repeat-each=2` `2/2`) para impedir la pérdida de selección de dirección guardada durante la hidratación SSR.
  - `e2e/checkout-turnstile.ts` instala la ruta simulada sobre `context` y envuelve idempotentemente `browser.newContext()` para cubrir también contextos secundarios (verificado en `e2e/u3-logistics-poka-yoke.spec.ts` bloqueando explícitamente `https://challenges.cloudflare.com/**` antes del mock y exigiendo `^e2e_` en `passCheckoutTurnstile`), añade identidades colombianas únicas (`createUniqueColombianIdentity`), generador de IMEI con dígito Luhn válido (`createUniqueValidImei`) y reposición de `SONY-WH1000XM5-BLACK` a `6 disponibles` entre ejecuciones.
  - `e2e/channel-accounts.spec.ts` (y `scripts/lib/mercado-libre-fixture.mjs`), `e2e/logistics-email-invoice.spec.ts`, `e2e/b2b-channel.spec.ts`, `e2e/admin-operations.spec.ts`, `e2e/p7-production-certification.spec.ts`, `e2e/catalog-media.spec.ts` y `e2e/p4-checkout-account-b2b.spec.ts` eliminan estado persistente entre repeticiones (serialización explícita de cuenta/lectura en canales + `sellerId` configurable y cierre `SUPERSEDED` válido en `ChannelSyncJob`, revocación en `finally`, `trackingCode` único y contraste `ENVIA`/`valorrecaudo` en Aveonline, `SerializedUnit` con UUIDs ordenados e IMEI Luhn único, anchos PNG únicos por repetición y posiciones dinámicas en medios).
  - **Ronda 2 `fix/security-audit-followup` (rechazo Kimi):**
    - `apps/web/components/catalog/product-media-gallery.tsx` añade `autoLoadModel` (por defecto `true` en tienda; `false` desde `CatalogMediaPreviewCard` en `apps/web/components/admin/catalog-media-forms.tsx`) y `e2e/catalog-media.spec.ts` abandona `/admin/catalogo/[id]` vía `about:blank` antes de instalar el observador `page.on("request")` (desconectándolo con `page.off` en `finally`), eliminando la carrera de red en `:324`; además captura y restaura los `ProductMedia` canónicos previos en `afterAll` y rastrea todos los sufijos/IDs `CmsMedia`.
    - `e2e/canonical-state.ts` y `e2e/checkout-turnstile.ts` eliminan la inflación sin kárdex de `StockLevel.onHand` en `clearCheckoutRateLimits`, restauran `browser.newContext` en `afterAll` y restauran stock canónico con liberación real de reservas (`OrderLifecycleService`/`releaseStock`) + asientos `InventoryLedger` `ADJUSTMENT` (100 % paridad de kárdex).
    - `scripts/lib/mercado-libre-fixture.mjs` valida `sellerId` y todos los IDs de recursos/URL como enteros seguros positivos (`parsePositiveSafeInteger`, rechazando `0` y valores `> Number.MAX_SAFE_INTEGER` con `400`) y expone `POST /__fixture/reset` (preservando secuencia monotónica de IDs remotos). `e2e/channel-accounts.spec.ts` usa referencia de evidencia única por corrida (`SETTLEMENT-E2E-<runTag>`), afirma el `<li>` exacto del ledger por `Pedido` + `Evidencia` (sin `.first()` global) y desvincula/revoca atómicamente cuentas/credenciales + retira ubicaciones temporales.
    - Se restaura todo estado canónico mutado (`StoreSettings`, `SHOWROOM`, `AdminUser ...c201`, `CmsPage`/`CmsMedia`, `LocalDeliveryZone`, `WholesaleTier`, `DomainOutbox`, `Review`, `ChannelAccount`/`IntegrationCredential`, ubicaciones temporales) en `cms-admin`, `cms-storefront`, `admin-operations`, `u3-orders-invoicing-poka-yoke`, `checkout-orders`, `logistics-email-invoice`, `meta-catalog-capi`, `u2-commercial-poka-yoke`, `p2-footer-reviews-banners` y `b2b-channel`.
  - **Ronda 3 `fix/security-audit-followup` (seguimiento Kimi sobre aislamiento Meta):**
    - `e2e/meta-catalog-capi.spec.ts` elimina toda revocación global por `provider: "meta"` / `environment` en `beforeAll` y `afterAll`, rastrea el UUID de cada credencial creada (incluida la creada vía UI en `/admin/integraciones` con `accountName` único y limpieza por UUID en `finally`), y concentra el cierre únicamente en `revokeCredentialsByIds` (`id: { in: [...] }`).
    - Añade prueba canaria real (`canary: preserves a valid foreign Meta credential after spec cleanup while revoking only spec-owned UUIDs`) que verifica el cierre por UUID de las credenciales del spec, crea credenciales Meta válidas ajenas (`LOCAL` y `STG`) tras `beforeAll` (respetando el índice único parcial `IntegrationCredential_meta_active_unique`), comprueba tras `cleanupSpecResources()` que permanecen activas y descifrables mientras los UUID del spec quedan revocados, y las revoca explícitamente por sus UUID en `finally`; cubierto además por guardia en `tests/vitest/mnt-qa-001-e2e-hygiene.test.ts` (`3/3`), `e2e/meta-catalog-capi.spec.ts --repeat-each=2` (`6/6`) y **suite completa `pnpm test:e2e`: `182/182` pasadas en `20.1m` (`0` fallos, `0` omitidas, sin reintentos)**.
    - **Dictamen independiente final (Kimi, `8e431d8`):** la cara A reprodujo la revocación global por `provider: "meta"`/`environment` y la omisión de la credencial creada por UI en el registro de limpieza; la cara B revoca únicamente UUID propios, incluida la credencial UI, y las canarias ajenas `LOCAL`/`STG` permanecen activas y descifrables tras la limpieza. Con la guardia `3/3`, la repetición Meta `6/6` y la E2E completa `182/182`, `MNT-QA-001` queda `[x]` certificado sin regresiones en los demás IDs.

**Riesgo residual:** otros fixtures comparten la base desechable y pueden introducir dependencias nuevas; deben conservar namespaces/UUID propios, identidades COD únicas y selectores acotados.

## 4. Matriz de la checklist A–G

| Área | Evaluación | Resultado |
| --- | --- | --- |
| **A. Infraestructura/red** | Parcial y pendiente de evidencia | HSTS, nosniff, frame deny, COOP/CORP/OAC, referrer y permisos están en `proxy.ts`; OWASP pasó con nonce en rutas dinámicas y excepción PPR explícita. No hay evidencia de WAF/DDoS, redirección HTTP real, certificado PRD ni restricción de acceso directo al origen. No se halló ACAO `*`, Swagger ni debug. Wompi quedó fuera de scripts/conexiones/frames y usa checkout alojado. |
| **B. Secretos** | Parcial por infraestructura externa | `.env*` ignorados, cliente admin `server-only`, bóveda AES-GCM y separación de claves verificadas en código. Gitleaks cubre PR/historial periódico y el escaneo local no halló secretos; `secret-scan` y `verify` deben permanecer verdes en GitHub, y se requiere evidencia de bóvedas PRD/rotación operativa. |
| **C. Auth/sesiones/acceso** | Fuerte en código, configuración PRD pendiente | MFA `aal2`, step-up, RBAC, cookies, timeout, recuperación, HIBP y ownership revisados. Hashing delegado a Supabase; su configuración PRD debe comprobarse. No se confirmó IDOR directo. |
| **D. Datos/RLS/backups** | Parcial | 137 tablas y 2.377 denegaciones reales pasaron. El rol runtime de mínimo privilegio y su gate vivo ya existen; falta evidencia PRD de red/cifrado gestionado/Object Lock y del rol desplegado. Backups GPG AES-256 y DR real pasaron en pruebas. No se almacenan tarjetas; Wompi delega captura. |
| **E. Entradas/lógica** | Certificado `[x]` en código | SQL parametrizado, React/JSON-LD seguros, uploads robustos, redirects allowlist, envío sellado, B2B, telemetría, SSRF DNS pinning, formularios cerrados, TOCTOU logístico, confianza/visibilidad COD, orden de cuotas Turnstile y validación estricta/origen/versión/presupuesto Aveonline certificados sobre `8e431d8`; las pruebas con proveedores reales pertenecen a Sandbox local/`M2`. |
| **F. Pagos/webhooks/APIs** | Parcial por infraestructura externa | Wompi valida firma, ambiente, referencia, moneda y monto exacto, con replay/estado protegido y checkout alojado sin script/PII. Integridad Aveonline/COD y cuotas distribuidas tempranas en webhooks/APIs fueron corregidas; WAF/origen protegido siguen pendientes de evidencia. Svix/Mercado Libre tienen firma y replay revisados. |
| **G. Errores/logs/monitoreo** | Implementado localmente; PRD pendiente | Errores públicos genéricos, traza de firmas/cuotas/500, exportación idempotente y canal local real verificados. Falta evidencia del destino on-call STG/PRD. |

## 5. Controles que sí quedaron respaldados

- **Superficie:** 69 módulos, 196 Server Actions y 238 Route Handlers bajo manifiesto; esto no garantiza reglas de negocio como CAPTCHA/cuotas.
- **RBAC/MFA:** acciones administrativas revisadas exigen permiso y MFA reciente; las pruebas negativas unitarias cubren suspensión/roles en múltiples servicios.
- **RLS:** 137 tablas, 685 denegaciones con grants forzados y 1.692 sobre Data API, total 2.377.
- **Wompi:** firma, routing por referencia, ambiente, moneda/monto, idempotencia, eventos tardíos y sincronización autenticada revisados y cubiertos por pruebas.
- **Concurrencia:** k6 superó contención de stock/cupones/checkout/pagos sin deadlocks ni dobles efectos.
- **Uploads:** solo admin + MFA, límites streaming, magic bytes, sin SVG/recursos externos, compensación R2 y pruebas maliciosas.
- **Backups/DR:** GPG AES-256, passphrase por descriptor, streaming multipart, restauración aislada y pruebas de integridad reales.
- **Errores y auditoría:** respuestas neutras, logs de error con nombres/códigos, redacción de metadatos y auditoría administrativa persistente.

## 6. Bloqueos de infraestructura antes de STG/PRD

Estos puntos no se marcan como vulnerabilidades confirmadas; se marcan como **evidencia obligatoria ausente**:

1. **TLS y borde:** certificado y cadena válidos, redirección HTTP→HTTPS, HSTS real, revisión de subdominios antes de `preload`, WAF/DDoS/bot rules y pruebas de bypass.
2. **Origen protegido:** aceptar tráfico solo desde Cloudflare/Vercel o mediante autenticación de origen. `TRUSTED_PROXY=cloudflare` confía en `cf-ray` + `cf-connecting-ip` (`apps/web/lib/security/request-context.ts:51-55`); si el origen es accesible directamente, un atacante puede falsificar IP y eludir cuotas.
3. **Supabase PRD:** hashing/algoritmo gestionado, JWT corto, refresh rotation/reuse, OTP expiración/frecuencia, rate limits, redirect allowlist, MFA y claves independientes.
4. **PostgreSQL:** puerto no público o allowlist privada, TLS con verificación, rol runtime de la sección `MNT-SEC-007`, pool y credenciales de migración separadas.
5. **R2/backups:** bucket privado, versioning y **Object Lock/retención** probados. El rol de backup puede borrar objetos huérfanos (`scripts/lib/r2-recovery-storage.mjs:270-272`), por lo que debe demostrarse que no puede borrar backups retenidos. Probar restauración fuera del runtime.
6. **Secretos:** rotación documentada y ensayada sin indisponibilidad para bóveda/cron/R2/Supabase. La bóveda conserva versiones antiguas para descifrar; los runbooks actuales son manuales y deben asignarse responsable/frecuencia.
7. **Observabilidad:** canal externo real, umbrales y simulacro de alerta, además de conservación segura de logs del hosting.
8. **Release:** ejecutar `release:verify` con attestaciones reales del mismo SHA y entorno; no aceptar `YES` autodeclarados sin evidencia.

## 7. Verificación ejecutada

| Comando/verificación | Resultado |
| --- | --- |
| Reproducción previa `fix/security-audit-followup` (rondas 1–3) | Reproducidas antes de corregir todas las brechas rechazadas: en ronda 3 `parseAveonlineQuoteResponse` aceptando `codTransportadora=1009` + `idtransportador=1009` + `codeTransportador=29` como `codEligible: true`, y tanto `parseAveonlineQuoteResponse` como `parseGuide` aceptando `contraentrega: "yes"` y `contraentrega: {}` como prepago; además de revocación global `provider: "meta"` en `e2e/meta-catalog-capi.spec.ts` (`beforeAll`/`afterAll`) y credencial Meta UI sin registro en `createdCredentialIds`. |
| `make check` | Guardas (`1.084` AST, `498` UI, `69` módulos, `196` Server Actions, `238` handlers, `guard:git` bloqueando `.gitleaksignore` y directivas inline, `docs` ≤ 13 KiB), ESLint `0` warnings, Prettier y typecheck en verde. |
| `pnpm audit:dependencies` | `No known vulnerabilities found` (`0` vulnerabilidades productivas altas/críticas). |
| `pnpm audit --audit-level=low` | `No known vulnerabilities found` (`minimatch@11.0.12`). |
| `pnpm test` | `121` archivos Vitest (`2.031` pruebas) + `7` archivos/`147` rutas públicas (`2.178` unitarias) + `709/709` pruebas Node de integración PG 17, todas en verde (`0` fallos, `0` omitidas). |
| `pnpm build` | Build productivo y standalone en verde (`8/8` tareas) sobre PostgreSQL 17 con las `66` migraciones aplicadas. |
| `verify-security-posture` sobre PostgreSQL 17.12-alpine limpio al HEAD | `137` tablas protegidas, `66` migraciones exactas, `0` errores incluyendo `WITH GRANT OPTION`, `pg_default_acl` global/esquema y ambos event triggers. |
| `pnpm test:rls` | `2.377` denegaciones reales en verde (`137` tablas: `685` SQL-grant + `1.692` Data API). |
| `pnpm test:owasp` | `OWASP HTTP verification passed: CSP, isolation, HTTPS, authn, CSRF, CORS and input limits.` sobre standalone conectado como `app_runtime`. |
| `pnpm test:k6` | `1.009/1.009` checks (`100.00%`), `0` deadlocks, `28` éxitos de dominio, `60` rechazos esperados, `0/921` fallos HTTP (`p(95)=356.35ms`, storefront `p(95)=134.5ms`) y `76` invariantes BD en verde. |
| `pnpm test:e2e` | **`182/182` pasadas en `20.1m`** (`0` fallos, `0` omitidas, sin reintentos), más `e2e/meta-catalog-capi.spec.ts --repeat-each=2` (`6/6` en `19.2s`). |
| Gitleaks `v8.30.1` (`ghcr.io/gitleaks/gitleaks:v8.30.1`) | A/B sobre 5 JWT sintéticos (incl. `// gitleaks:allow`): `4/5` sin bandera vs. **`5/5` detectados** con `--ignore-gitleaks-allow`; `0` falsos positivos en fixtures permitidos; y `0` filtraciones en `167` commits (`gitleaks git --config .gitleaks.toml --ignore-gitleaks-allow`). |
| Dictamen independiente final de Kimi sobre `8e431d895c494c27076191418d2fb24de0d05de9` | `MNT-SEC-006` y `MNT-QA-001` `[x]` certificados mediante A/B: aliases/COD ambiguos Aveonline rechazados *fail-closed* y limpieza Meta acotada a UUID propios con canarias ajenas preservadas; `182/182` E2E y sin regresiones en `MNT-SEC-001`..`005`/`007`..`012`. |

Todos los hallazgos `MNT-SEC-001`..`012` y `MNT-QA-001` quedan `[x]` **Resueltos** y certificados. Los bloqueos de infraestructura externa de la sección 6 siguen pendientes antes de promover a STG/PRD; el despliegue STG/PRD no está certificado.

## 8. Prompt para el agente de VS Code

Entrega esta sección junto con el documento completo. El agente debe conservar los IDs y actualizar sus estados con evidencia.

```text
Actúa como implementador senior de seguridad del monorepo MundoNetTech. Lee AGENTS.md, docs/SECURITY_AUDIT.md y los documentos enlazados por docs/INDEX.md solo cuando correspondan. El objetivo es corregir el 100 % de los hallazgos abiertos o refutarlos con evidencia ejecutable; no basta explicar qué harías.

Reglas de trabajo:
1. Respeta el flujo Implementador de AGENTS.md y conserva el documento de auditoría. Trabaja en una rama autorizada, sin tocar develop directamente ni abrir PR por tu cuenta. No borres hallazgos para declarar éxito.
2. Primero reproduce MNT-SEC-001, MNT-SEC-002, MNT-SEC-005 y MNT-SEC-006 con pruebas negativas que fallen por la razón exacta descrita. Después corrige por capas pequeñas y ejecuta pruebas tras cada capa.
3. Orden obligatorio: MNT-SEC-001 y 002; MNT-SEC-006; MNT-SEC-003/004/005; MNT-SEC-007/008; MNT-SEC-009/010/011/012; MNT-QA-001. No simplifiques el alcance para evitar migraciones, configuración, pruebas o documentación. En MNT-QA-001 corrige fixtures/selectores y aislamiento, no el comportamiento productivo ni las afirmaciones de seguridad.
4. No uses como refutación: “la UI lo exige”, “CORS/Origin”, “UUID/fingerprint/BigInt”, “ya hay CAPTCHA en login”, “las suites estaban verdes”, “PRD no está desplegada”, “WAF lo resolverá después”, “SRI es imposible” o “RLS protege también al superusuario”. Cada refutación debe señalar el flujo imposible con código y una prueba que lo demuestre.
5. Toda corrección debe mantener dinero BigInt, B2B congelado, idempotencia/replays, RLS/Data API, MFA/RBAC, respuestas neutras y cero PII/secretos en logs. No introduzcas dependencias sin verificar manifest/lockfile y justificar su necesidad.
6. Las cuotas deben ser distribuidas y fail-closed, con IP verificada y sujetos estables; los contadores por proceso no bastan. Origin/Turnstile no reemplazan rate limiting y rate limiting no reemplaza CAPTCHA.
7. Para Wompi/Aveonline, no cambies firma, importes, estados o idempotencia sin pruebas reales de proveedor simulado en el límite. No generes guías/cobros reales.
8. Para el rol PostgreSQL, conserva las 2.377 denegaciones y prueba tanto las operaciones permitidas como DDL/auth no autorizados. No declaras mínimo privilegio solo por añadir un texto de documentación.
9. Para infraestructura externa, no inventes certificados, WAF, Object Lock, alertas o attestaciones. Entrega los cambios/configuraciones comprobables que falten y deja bloqueada la promoción hasta que una persona aporte evidencia real.
10. Actualiza docs/SECURITY.md, docs/OBSERVABILITY.md, docs/OPERATIONS.md, README de paquetes y docs/SECURITY_AUDIT.md cuando un control cambie. Corrige especialmente la afirmación falsa de cuota Wompi y los contadores desactualizados si corresponden.
11. Añade tests profundos en la convención existente: casos negativos, concurrencia, múltiples procesos cuando corresponda, replay idempotente, secretos/PII ausentes y la ruta real standalone. No te limites a mocks ni a importar módulos.
12. Ejecuta como mínimo make check, pnpm test, pnpm build, verify-security-posture sobre PostgreSQL limpio al HEAD, pnpm test:rls, pnpm test:owasp, pnpm test:k6 y pnpm test:e2e. Ejecuta pnpm audit:dependencies y resuelve también la baja de minimatch en desarrollo. No declares finalizado con una prueba roja o sin ejecutar.
13. Después de pruebas, revisa git status y elimina únicamente artefactos generados por tu ejecución que no pertenezcan al cambio. No toques archivos ajenos.

Formato de entrega por cada ID:
- Estado: RESUELTO o REFUTADO.
- Causa raíz y cambio real, con archivos/líneas.
- Prueba reproducible y resultado que demuestra el exploit antes y su bloqueo después.
- Riesgo residual y trabajo de infraestructura pendiente, si existe.
- Commit(s) de la rama y comandos de verificación completos.

No presentes una lista de recomendaciones como si fuera una corrección. El trabajo termina cuando todos los IDs están resueltos o refutados con evidencia y la auditoría independiente puede repetir las pruebas.
```
