# Auditoría Profunda de Seguridad — MundoNetTech

> Documento de hallazgos y remediación. Alcance revisado: commit `049d34c` (`develop`). Las afirmaciones de seguridad se validan contra código y pruebas, no contra la documentación. Los estados son **Abierto**, **En corrección**, **Resuelto** o **Refutado con evidencia**.
>
> **Remediación acotada:** `MNT-SEC-001`..`008` y `MNT-QA-001` están certificados. `MNT-SEC-009`..`012` quedan implementados `[R]` con reproducción previa y pruebas de bloqueo, pendientes de auditoría independiente; este cambio **no declara completada la auditoría global** ni habilita STG/PRD.

## 1. Resumen ejecutivo

Se confirmaron **dos vulnerabilidades de severidad alta en lógica de negocio**:

1. **Envío gratuito por omisión de cotización** al confirmar un pedido a domicilio.
2. **Automatización ilimitada de checkout**, con reserva de inventario hasta por siete días mediante COD y envío de correos a identidades no verificadas.

También se identifican riesgos medios y bajos en exposición a terceros, rate limiting, integridad analítica, cotizaciones Aveonline, privilegios del runtime PostgreSQL, monitoreo, SSRF y autorización transaccional. Las condiciones de Cloudflare, red, TLS, Supabase PRD, Object Lock y alertas externas **no se pueden certificar desde este repositorio** y son bloqueos de salida, no vulnerabilidades que se deban inventar.

El proyecto tiene controles fuertes de MFA/RBAC/RLS, validación de pagos, manejo de dinero `BigInt`, idempotencia, uploads, cabeceras y pruebas de concurrencia. No se confirmó ejecución remota de código, inyección SQL, bypass de MFA ni IDOR directo en las rutas revisadas. Estos resultados positivos **no eliminan** los hallazgos de negocio: las suites actuales no ejercitan los escenarios abusivos descritos aquí.

**Prioridad actual:** `MNT-SEC-001`..`008` y `MNT-QA-001` están certificados; `MNT-SEC-009`..`012` están `[R]` y requieren auditoría independiente antes de `[x]`. No habilitar PRD sin evidencia real de los bloqueos de infraestructura de la sección 6. Las colisiones Gemini/`MAIN*` quedaron reproducidas y corregidas; cualquier fallo E2E ajeno se reporta por separado sin reclasificarlo como vulnerabilidad de estos IDs.

## 2. Método, evidencia y límites

Trabajo realizado:

- Revisión de rutas públicas y privadas, Server Actions, proxy, autenticación, MFA, sesiones, RBAC, servicios de cuenta/posventa, webhooks, Wompi, Aveonline, OAuth, uploads, exports, backups y CI.
- Revisión de migraciones y postura RLS/Data API, privilegios del cliente Prisma y validación de release.
- Búsqueda de XSS, sinks HTML, SQL dinámico, redirects, SSRF, exposición de secretos y logs sensibles.
- Revisión específica de los cambios recientes de checkout Wompi y cotización/envíos Aveonline, que no quedan cubiertos por una certificación anterior.
- Ejecución de guardas, build, pruebas unitarias/integrales, matriz RLS, OWASP y k6. El resultado E2E y los fallos de aislamiento se registran en la sección 7.

Límites:

- No se ejecutó pentesting activo contra `mundonettech.co`, STG, proveedores reales ni cargas reales de pago/guía. STG y PRD no estaban aprovisionados según `docs/STATE.md` y `docs/PLAN.md`.
- No se leyeron archivos `.env` ni secretos. La búsqueda estática no encontró secretos productivos evidentes, pero **no equivale a un escaneo completo de historial con Gitleaks**, herramienta que no está instalada en el equipo.
- La configuración de DNS, CDN/WAF, red de origen, Supabase PRD, IAM, buckets, schedulers y alertas externas requiere evidencia del proveedor.
- Los exploits de negocio se demuestran mediante la cadena exacta de código y escenarios reproducibles; no se crearon órdenes fraudulentas reales.

## 3. Hallazgos

### MNT-SEC-001 — Alta: omisión de cotización permite envío gratuito

**Estado:** Resuelto · **Clase:** manipulación de precio / lógica de negocio.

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

**Estado:** Resuelto · **Clase:** abuso de función, inventario y fraude operativo.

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

**Riesgo residual:** las cuotas requieren IP de proxy verificada y origen no accesible directamente; NAT compartido puede producir falsos positivos que deben vigilarse sin desactivar defensas. COD previo sin avance queda en revisión `LEGACY` al migrar. No se generaron correos, cobros ni guías reales.

**Refutaciones que no serían válidas:** “ya existe Turnstile en login”, “Origin está validado”, “la expiración libera stock”, “k6 pasa” o “PRD aún no está activa”. Origin no autentica a un script y la expiración no evita el abuso repetido.

### MNT-SEC-003 — Media: JavaScript de Wompi se ejecuta en una página con PII y token de recibo

**Estado:** Resuelto · **Clase:** exposición a terceros / cadena de suministro.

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

**Estado:** Resuelto · **Clase:** agotamiento de recursos y diferencia documento-código.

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

**Riesgo residual:** las cuotas dependen de IP de proxy verificada y de que el origen no sea accesible directamente; NAT compartido puede producir falsos positivos. La protección WAF/DDoS de borde sigue siendo evidencia de infraestructura obligatoria, no sustituida por estos buckets.

### MNT-SEC-005 — Media: telemetría pública permite contaminar analítica

**Estado:** Resuelto · **Clase:** integridad de datos / escritura anónima.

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

**Estado:** Resuelto · **Clase:** precio y elegibilidad logística.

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

**Riesgo residual:** no se contactó Aveonline real/sandbox. Antes de habilitar una cuenta o transportadora COD debe comprobarse que devuelve la evidencia exigida; si no, permanece no elegible por diseño. La caché estimada solo conserva disponibilidad prepagada, no certifica cobertura COD.

### MNT-SEC-007 — Media: no se certifica mínimo privilegio del runtime PostgreSQL

**Estado:** Resuelto · **Clase:** brecha de control de autorización y despliegue.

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

- Las migraciones `60`–`62` crean `app_runtime_grants` (`NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION`) y `app_runtime` como única identidad `LOGIN`, `INHERIT` y `BYPASSRLS` explícito, revocan `extensions`/`CREATE ON DATABASE`/`ADMIN OPTION`, sellan `immutable_unaccent` como `SECURITY DEFINER` (`SET search_path = pg_catalog, public`), migran `lifecycle-service`/`segmentation-service` a `sha256(convert_to(..., 'UTF8'))` y retiran la extensión no usada `pg_net` (`DROP EXTENSION IF EXISTS pg_net`) que exponía el esquema `net` a `PUBLIC` en Supabase. `verifyRuntimeRolePosture` valida flags, membresías, DML de las 137 tablas, `SELECT` exclusivo sobre `_prisma_migrations` (incluidos privilegios a nivel de columna vía `has_any_column_privilege`), funciones individuales, cero vistas/tablas foráneas públicas, cero ownership de objetos (`pg_class`/`pg_proc`/`pg_namespace`/`pg_type`/`pg_database`) y cero acceso a `auth`, `extensions` o cualquier otro esquema no público (`vault`, `storage`, `net`, etc.); PostgREST y las 137 tablas deny-by-default no cambian.
- La configuración Prisma y de recuperación separa `DIRECT_URL` para migraciones/respaldos; `pnpm db:provision-runtime` fija la contraseña por conexión administrativa sin imprimirla. `release:verify` exige usuario runtime y migrador distinto por configuración y comprueba en vivo `current_user`, flags, membresías, ownership y ACL mediante `verifyRuntimeDatabasePrivileges`; `/api/health/ready` exige además identidad `app_runtime` no superusuario en `STG`/`PRD`.
- La auditoría independiente reprodujo 4 bypasses adicionales en la versión inicial (grant por columna `UPDATE (migration_name)` en `_prisma_migrations`, acceso a esquema `vault`, vista pública sobre `auth.users`, ownership de función y acceso real de `app_runtime` a `net.*` en Supabase local) y verificó su bloqueo definitivo: los 16 mutantes fallan en `tests/database-security.test.mjs`, los 4 escenarios en vivo fallan en `tests/mnt-security-runtime.test.mjs`, Supabase local (`:54422`) queda con `0` errores y `0` acceso no público, y las 2.377 denegaciones permanecen verdes. Los standalone de E2E/OWASP/k6 corren con `app_runtime`.

**Riesgo residual:** `BYPASSRLS` es una decisión explícita porque no existen políticas para el backend; una credencial runtime comprometida conserva acceso a los datos aplicativos permitidos. Deben protegerse la URL, el origen y la identidad migradora, y repetir la verificación real en cada STG/PRD. El fallback `postgres` queda limitado al desarrollo local y no supera el release. Supabase puede asignar al migrador `postgres`/`supabase_admin` una membresía con `ADMIN OPTION`; se admite solo por su privilegio previo y cualquier otro miembro falla la postura.

### MNT-SEC-008 — Media: eventos de ataque sin canal de alerta y webhooks rechazados sin traza prometida

**Estado:** Resuelto · **Clase:** detección y respuesta.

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

- Wompi (incluidos ambiente divergente y propiedades obligatorias no firmadas), Resend/Svix y Mercado Libre (validando el sobre de firma antes de consultar BD y registrando también rechazos `401` de vendedor no autenticado) clasifican `INVALID_SIGNATURE` y esperan `recordSecurityEvent` antes de sus respuestas 400/401, con eventos cerrados `WEBHOOK_{WOMPI,RESEND,MERCADO_LIBRE}_SIGNATURE_REJECTED` y metadatos `{provider, reason}`. Webhooks y los cinco schedulers `/api/jobs/*` registran rechazos `401` (`SCHEDULER_AUTH_FAILED`), cuotas (`*_RATE_LIMITED`) y errores `500` (`APPLICATION_ERROR`) con fallback HMAC si faltan cabeceras de proxy; conflictos autenticados y validaciones ordinarias no se etiquetan como ataques de firma. `/admin/auditoria?tab=eventos` (`audit:read`) expone globalmente `SecurityEvent` en `es-CO` con ocurrencias y metadatos redactados, sin PII ni hashes (verificado con WCAG 2.1 AA y `0` overflow en `375`/`1440 px`).
- `SecurityAlertService` evalúa ventanas cerradas de cinco minutos con catch-up de 24 h y suma `occurrences` monotónico para no perder ráfagas: 5 firmas inválidas, 10 fallos de autenticación (incluyendo `SCHEDULER_AUTH_FAILED`), 20 límites de cuota o 3 errores `500` de webhooks/schedulers; también exporta anomalías `payments.review`/`payments.partial-review` abiertas. Cada regla/ventana se inserta con `ON CONFLICT` en `DomainOutbox` como `security.alert.dispatch.v1`, sin PII ni metadatos crudos.
- `getSecurityAlertChannel` valida la URL en origen mediante `validateSecurityAlertChannelUrl` (sin query strings ni hosts privados fuera de `LOCAL`) y `domainEventWorker` aísla errores de configuración del canal de alertas para no detener correos, envíos, DIAN ni Meta CAPI. `SecurityAlertDispatcher` entrega JSON HTTPS firmado HMAC-SHA256 con timestamp, `Idempotency-Key`, `alertId` estable y `redirect: "error"`. `release:verify` rechaza IPs privadas/internas ya en `validateReleaseConfiguration`, exige `RELEASE_ALERT_CHANNEL_VERIFIED`, envía una sonda `CHANNEL_PROBE` real y reencola dead-letters con auditoría `SECURITY_ALERT_RECOVERY_QUEUED`; `docs/OBSERVABILITY.md` define contrato y runbooks on-call alineados con `/admin/auditoria?tab=eventos`.
- La auditoría independiente reprodujo los huecos iniciales (10× Mercado Libre `401` y 15× `/api/jobs/health` `401` sin `SecurityEvent`, Wompi ambiente/propiedades como `INVALID_INPUT`, caída `500` del `DomainEventWorker` con URL inválida, `169.254.169.254` aceptada en configuración de release y ausencia de vista `SecurityEvent` en `/admin/auditoria`) y verificó su bloqueo definitivo en pruebas unitarias, integración PG17, standalone en vivo y E2E (`181/181`).

**Riesgo residual:** se probó un receptor HTTP local real, no un proveedor on-call comercial. STG/PRD deben configurar un receptor HTTPS compatible, comprobar la sonda y confirmar recepción humana antes de `RELEASE_ALERT_CHANNEL_VERIFIED=YES`. El receptor debe deduplicar por `alertId`; la disponibilidad de los schedulers y del canal sigue siendo un control operativo. Una anomalía persistente puede generar un recordatorio por ventana. El catch-up cubre 24 h; una interrupción mayor exige revisar los eventos históricos manualmente.

### MNT-SEC-009 — Media/baja: CSP permite scripts inline y el nonce no participa en la política

**Estado:** Resuelto · `[R]` en auditoría independiente · **Clase:** defensa en profundidad XSS / cadena de suministro.

**Evidencia**

- `apps/web/proxy.ts:59-76`: `script-src 'self' 'unsafe-inline'` más Cloudflare y Wompi.
- `apps/web/proxy.ts:187` genera un nonce y `:284` lo envía como `x-nonce`, pero la CSP no contiene ningún `nonce-<valor>`.
- `apps/web/components/auth/turnstile-field.tsx:91-97`: el atributo nonce del script no compensa su ausencia en la directiva.

**Riesgo:** una futura inyección HTML tendrá menos contención. El único sink `dangerouslySetInnerHTML` encontrado fue JSON-LD, correctamente escapado por `serializeJsonLd`; no se afirma un XSS actual.

**Corrección requerida**

- Evaluar nonce/hash con la compatibilidad real de Next 16 + Cache Components/PPR sobre standalone. No añadir `strict-dynamic` a ciegas: la documentación actual advierte incompatibilidad.
- Si no puede eliminarse `'unsafe-inline'`, documentar el riesgo aceptado y reducir terceros y sinks, manteniendo pruebas de inyección. SRI solo para recursos versionados/estables; no romper Turnstile/Wompi con un hash inválido.

**Remediación implementada**

- La documentación instalada de Next 16 (`content-security-policy.md`, líneas 179–197 y 385–415) confirma que el nonce exige renderizado dinámico y es incompatible con PPR. Por eso `apps/web/proxy.ts` emite nonce CSPRNG por request en rutas sensibles dinámicas (auth, admin, cuenta, carrito/checkout, recibos, propuestas y seguimiento), retira `'unsafe-inline'` allí y nunca añade `'strict-dynamic'`. Los headers de request se reconstruyen, se elimina cualquier `x-nonce` del cliente y se propaga nonce+CSP también en rewrites anticipados.
- PPR y documentos estáticos de error conservan una excepción inline explícita; no se cambió `cacheComponents` ni se degradó rendimiento. Turnstile conserva su nonce y Wompi sigue fuera de `script-src`, `connect-src` y `frame-src`. JSON-LD continúa limitado a `serializeJsonLd`, sin nuevos sinks.
- Reproducción: la prueba inicial falló en `/admin/login` con `script-src 'self' 'unsafe-inline'...` y ningún nonce. Después, las pruebas de rotación/política pasan y `scripts/verify-web-security.mjs` exige nonce en respuestas activas, ausencia de inline sin nonce y coincidencia exacta en cada script ejecutable del HTML standalone; los 404 estáticos quedan clasificados dentro de la excepción.

**Riesgo residual:** una futura inyección HTML en contenido PPR/estático aún encuentra `'unsafe-inline'`; es la excepción aceptada por compatibilidad documentada, no una afirmación de eliminación total de XSS. Las rutas dinámicas sensibles sí bloquean ese payload sin nonce. Cloudflare sigue siendo el único origen de script de terceros.

### MNT-SEC-010 — Baja: validación SSRF no resuelve ni fija direcciones IP

**Estado:** Resuelto · `[R]` en auditoría independiente · **Clase:** SSRF por DNS/rebinding desde credenciales administrativas.

**Evidencia**

- `packages/integrations/src/integration-utils.ts:124-187` bloquea literales privados y `:189-216` valida HTTPS, pero no resuelve DNS.
- `packages/integrations/src/integration-http.ts:42-46` ejecuta `fetch` normal sin dispatcher/lookup que restrinja la IP conectada.
- URLs administrables usan ese validador, por ejemplo `packages/integrations/src/resend.ts:94` y `shipping-providers.ts:364-419`.

**Alcance:** requiere un actor con permiso administrativo de integraciones o una credencial ya manipulada. No es un SSRF anónimo. Un hostname público que resuelva a loopback, RFC1918, link-local o metadata puede saltarse la validación lexical.

**Corrección requerida**

- Preferir allowlists de hosts oficiales en STG/PRD.
- Si se permiten hosts personalizados, validar todas las IPs en el momento de conexión con un lookup seguro, cubriendo rebinding, IPv6, NAT64 y redes especiales; conservar TLS/SNI y `redirect: "error"`.
- Probar hostname → IP privada, cambio DNS entre resoluciones y respuestas redirigidas.

**Remediación implementada**

- `packages/integrations/src/integration-http.ts` incorpora `undici@7.30.5` como dependencia directa y un dispatcher por petición. `createPinnedLookup` valida todas las direcciones devueltas (máximo 32) en el momento de conectar, bloquea resultados vacíos/mixtos, IPv4 privada, loopback, CGNAT, link-local, metadata, benchmarks/documentación, IPv6 ULA/multicast, IPv4-mapeado, NAT64, 6to4/Teredo y otras redes especiales. La conexión usa exactamente la lista validada; TLS/SNI conserva el hostname y `redirect: "error"` se mantiene. Los errores `UNSAFE_ADDRESS` se propagan por la cadena `cause` sin convertir el bloqueo en un resultado externo exitoso ni revelar host/IP.
- `integration-utils.ts` clasifica direcciones por bytes, no por prefijos textuales. Loopback solo se permite explícitamente en clientes `LOCAL`; un hostname público que resuelva a loopback sigue rechazado. Resend exige `api.resend.com` y Aveonline `app.aveonline.co` fuera de `LOCAL`; DIAN y alertas personalizadas comparten el pinning.
- Las 18 pruebas iniciales fallaron por ausencia del lookup/dispatcher y por aceptar hosts personalizados. Después, `tests/vitest/mnt-security-010.test.ts` pasa 21/21: loopback/RFC1918/metadata/IPv6/mapped/NAT64, mezcla pública+privada, segunda resolución pública→privada, doce rechazos concurrentes, transporte real que devuelve `UNSAFE_ADDRESS` antes del socket y respuesta 302 sin acceso al destino de metadata. Las 110 pruebas focalizadas de proveedores y las 700 de integración confirman idempotencia, replays y fixtures `LOCAL`.

**Riesgo residual:** la allowlist no sustituye la protección de red de salida ni valida la identidad de proveedores personalizados más allá de TLS. Deben vigilarse cambios de endpoints oficiales y conservar origen/control de egreso. La protección cubre el transporte `fetchWithLimit`; otro cliente HTTP nuevo debe adoptar la misma primitiva.

### MNT-SEC-011 — Baja: nuevas mutaciones logísticas no revalidan actor dentro de transacción

**Estado:** Resuelto · `[R]` en auditoría independiente · **Clase:** TOCTOU de autorización / regresión del invariante.

**Evidencia**

- `apps/web/lib/actions/admin-logistics.ts:78-97`: `authorize` valida sesión + MFA antes de la operación.
- `:596-622` (actualización de origen), `:721-749` (sincronización Aveonline) y `:790-858` (configuración de transportadoras) escriben directamente en transacciones sin `assertAdminActorInTransaction`, `FOR SHARE` ni servicio equivalente.
- `docs/SECURITY.md:180` afirma que las mutaciones sensibles revalidan actor dentro de transacción.

**Impacto:** una suspensión/cambio de rol entre el preflight y el commit puede aplicarse. La ventana es corta y requiere una sesión administrativa válida inicialmente, por eso la severidad es baja.

**Corrección requerida:** revalidar actor y permiso con lock dentro de cada transacción antes de escribir, idealmente mediante un servicio de dominio compartido. Añadir pruebas de suspensión, borrado y downgrade entre preflight y commit.

**Remediación implementada**

- `apps/web/lib/actions/admin-logistics.ts` invoca `assertAdminActorInTransaction` al inicio de las tres transacciones señaladas: actualización manual de origen, sincronización Aveonline y configuración de transportadoras. La primitiva consulta `AdminUser FOR SHARE`, exige `ACTIVE`, `deletedAt IS NULL` y `fulfillment:write`; la configuración además vuelve a exigir `canManageDeliveryZones`, cerrando el downgrade a `FULFILLMENT` aunque conserve ese permiso. Los rechazos se mapean al mismo error neutro y ocurren antes de escrituras o `AdminActionLog`.
- Las tres reproducciones iniciales demostraron que ninguna mutación consultaba `AdminUser` y que la operación se aceptaba. Después, `tests/vitest/mnt-security-011-cases.ts`, registrada por `a2-admin-action-persistence.test.ts` para compartir una sola fixture PG17, pasa 4/4: suspensión, borrado lógico, downgrade y seis intentos concurrentes tras suspensión. La operación que sincroniza la suspensión se rechaza sin auditoría; otras solo pueden terminar antes de ese commit. La suite completa pasa 17/17 sin colisión de puertos.

**Riesgo residual:** si la suspensión se confirma después de la revalidación bloqueada, la mutación se linealiza antes de la suspensión; si ya ganó la carrera, se rechaza. El MFA se valida en el preflight como antes y no se retiene una transacción durante HTTP de Aveonline.

### MNT-SEC-012 — Baja: huecos de higiene de entrada y cadena de suministro

**Estado:** Resuelto · `[R]` en auditoría independiente.

- `apps/web/lib/actions/b2b-public.ts:230` y `:307` usan `Object.fromEntries(formData)` y esquemas no estrictos, en vez de `closedFormObject`; duplicados/campos desconocidos no se rechazan de forma homogénea. `verifyWompiPaymentAction` (`apps/web/lib/actions/payments.ts:330-338`) tampoco cierra el formulario. No se demostró escalación por esta vía, pero contradice el invariante de entrada y debe unificarse.
- `.gitleaks.toml` existe, pero `.github/workflows/ci.yml` no ejecuta Gitleaks ni otra herramienta de secretos. No se certificó el historial completo.
- La auditoría completa reportó `minimatch@11.0.9` (GHSA-3924-r96c-gp9w) en herramientas de desarrollo; actualizar a `>=11.0.10`. `pnpm audit:dependencies` no encontró vulnerabilidades productivas altas/críticas.
- Las acciones GitHub están fijadas por SHA, pero las imágenes de contenedor usan tags (`postgres:17.12-alpine`, `grafana/k6:1.3.0`) sin digest.

**Corrección requerida:** cerrar formularios, añadir escaneo de secretos en PR y periódico con allowlist revisada, actualizar la dependencia y fijar imágenes por digest. No borrar fixtures de prueba para simular que el escaneo pasa.

**Remediación implementada**

- `b2b-public.ts` aplica `closedFormObject` y esquemas `.strict()` en captura/aceptación antes de Turnstile, cuotas o checkout; el honeypot también queda dentro del contrato. `verifyWompiPaymentAction` cierra `token/externalId` antes de IP, BD o proveedor. Los siete fallos iniciales (tres formularios + cuatro controles supply-chain) quedan bloqueados; se añadió además un replay B2B válido que reutiliza `keyHash`, `subjectHash` y `requestHash` sin duplicar la oportunidad, mientras los recorridos Wompi/B2B y las 700 pruebas de integración conservan sus replays.
- CI añade `secret-scan` con `gitleaks/gitleaks-action@e0c47f4f8be36e29cdc102c57e68cb5cbf0e8d1e` (v3.0.0), Gitleaks `8.30.1`, `fetch-depth: 0`, historial completo en PR y ejecución semanal. La acción queda dentro de `verify`; el evento periódico no dispara suites pesadas. `.gitleaks.toml` ya no excluye archivos de prueba completos: combina rutas de fixtures y marcadores concretos.
- `minimatch` quedó en `11.0.12` mediante override (`>=11.0.10`), sin `11.0.9`; `pnpm audit --audit-level=low` devuelve cero vulnerabilidades. PostgreSQL `17.12-alpine` y k6 `1.3.0` conservan tag y añaden digest SHA-256 en CI, integración, recuperación y k6.
- Escaneo local real: 155 commits/21,86 MB de historial y 15,35 MB del árbol Git relevante, sin hallazgos. Las 21–22 detecciones iniciales eran fixtures deterministas y motivaron la allowlist acotada, no su borrado. Las pruebas `mnt-security-012-supply-chain` pasan 4/4 y `foundation.test.mjs` 21/21.

**Riesgo residual:** repositorios de una organización necesitan `GITLEAKS_LICENSE`; el job real de GitHub Actions aún debe observarse en CI. El escaneo local no reemplaza rotación si un secreto se descubre después. Un escaneo físico inicial incluyó artefactos ignorados y encontró también `apps/web/.env.local` local no versionado; sus valores no se imprimieron ni se modificaron. El resultado limpio corresponde al árbol Git e historial, no a artefactos generados/locales.

### MNT-QA-001 — Baja: aislamiento deficiente de la compuerta E2E

**Estado:** Resuelto · **Clase:** integridad de pruebas, no vulnerabilidad productiva confirmada.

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

**Riesgo residual:** otros fixtures comparten la base desechable y pueden introducir dependencias nuevas; deben conservar namespaces/UUID propios y selectores acotados.

## 4. Matriz de la checklist A–G

| Área | Evaluación | Resultado |
| --- | --- | --- |
| **A. Infraestructura/red** | Parcial y pendiente de evidencia | HSTS, nosniff, frame deny, COOP/CORP/OAC, referrer y permisos están en `proxy.ts`; OWASP pasó con nonce en rutas dinámicas y excepción PPR explícita. No hay evidencia de WAF/DDoS, redirección HTTP real, certificado PRD ni restricción de acceso directo al origen. No se halló ACAO `*`, Swagger ni debug. Wompi quedó fuera de scripts/conexiones/frames y usa checkout alojado. |
| **B. Secretos** | Parcial | `.env*` ignorados, cliente admin `server-only`, bóveda AES-GCM y separación de claves verificadas en código. Gitleaks cubre PR/historial periódico y el escaneo local no halló secretos; falta CI real y evidencia de bóvedas PRD/rotación operativa. |
| **C. Auth/sesiones/acceso** | Fuerte en código, configuración PRD pendiente | MFA `aal2`, step-up, RBAC, cookies, timeout, recuperación, HIBP y ownership revisados. Hashing delegado a Supabase; su configuración PRD debe comprobarse. No se confirmó IDOR directo. |
| **D. Datos/RLS/backups** | Parcial | 137 tablas y 2.377 denegaciones reales pasaron. El rol runtime de mínimo privilegio y su gate vivo ya existen; falta evidencia PRD de red/cifrado gestionado/Object Lock y del rol desplegado. Backups GPG AES-256 y DR real pasaron en pruebas. No se almacenan tarjetas; Wompi delega captura. |
| **E. Entradas/lógica** | Controles altos y acotados `[R]` | SQL parametrizado, React/JSON-LD seguros, uploads robustos y redirects allowlist. Envío, anti-automatización, B2B y telemetría certificados; SSRF DNS pinning, formularios cerrados y TOCTOU logístico quedan implementados `[R]` con pruebas negativas/concurrencia. |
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
| Reproducción previa `MNT-SEC-003/004/005` | 12 pruebas rojas por las causas documentadas: widget + seis `customer-data:*`, cero cuotas distribuidas, petición webhook 21 admitida, lote de 2.000 aceptado y evento unitario rechazado. `MNT-QA-001` reprodujo además dos esperas Gemini y la colisión `MAIN`/`MAIN-*` en la E2E completa original. |
| Reproducción y bloqueo `MNT-SEC-007/008` | 6 pruebas rojas iniciales + 8 brechas adicionales detectadas en auditoría independiente (grant por columna en `_prisma_migrations`, esquemas `vault`/`net`, vista pública, ownership de función, ML/Wompi/`/api/jobs/*` `401` sin evento, caída del worker ante URL inválida, `169.254.169.254` en release y vista `/admin/auditoria?tab=eventos`). Todo bloqueado y verificado: 16 mutantes de rol, Supabase local sin `pg_net`, 2.377 denegaciones, concurrencia 12→1 y 6→1, workers 2→1, replay sin efecto, receptor HTTP HMAC real y drenaje de 101 dead-letters (`remaining=0`) en verde. |
| Reproducción y bloqueo `MNT-SEC-009`..`012` | 26 fallos iniciales en CSP/SSRF/formularios/supply-chain y 3 carreras TOCTOU separadas. Después: CSP/nonce en standalone, 21 pruebas DNS/redirects, 4 TOCTOU con seis concurrentes, 4 supply-chain, formularios y replay B2B en verde; Gitleaks sin hallazgos en árbol e historial. |
| `make check` | Guardas, ESLint, Prettier y typecheck en verde. |
| `pnpm audit:dependencies` | Sin vulnerabilidades productivas altas/críticas conocidas. |
| `pnpm audit --audit-level=low` | Sin vulnerabilidades conocidas; `minimatch@11.0.12` corrige GHSA-3924-r96c-gp9w. |
| `pnpm test` | 120 archivos/2.004 pruebas Vitest + 7 archivos/142 rutas públicas, y 700 pruebas Node de integración PostgreSQL, todas en verde (`0` fallos). Incluye `009`..`012`, DNS/rebinding, TOCTOU concurrente, formularios, replays, 16 mutantes de rol y toda la cobertura previa. |
| `pnpm build` | Build productivo y standalone en verde (`8/8` tareas), incluidas las migraciones `60`–`62` en Supabase local. |
| `verify-security-posture` en PostgreSQL limpio al HEAD | 137 tablas protegidas, 62 migraciones, rol runtime/membresías/ACL/ownership y manifiesto exacto en verde dentro de `tests/database-security.test.mjs` sobre base desechable y sin acceso no público en Supabase local. |
| `pnpm test:rls` | 2.377 denegaciones reales en verde (`137` tablas: `685` SQL-grant + `1.692` Data API). |
| `pnpm test:owasp` | CSP con nonce en respuestas dinámicas y coincidencia exacta en scripts ejecutables del HTML, excepción estática documentada, ausencia de `wompi.co`, aislamiento, HSTS, authn, CSRF/CORS y límites de entrada en verde sobre standalone conectado como `app_runtime`. |
| `pnpm test:k6` | 100 % checks, 76 invariantes, cero deadlocks y cero resultados inesperados sobre el build final conectado como `app_runtime`. |
| Reproducción adversaria en vivo (standalone + PG17) | `MNT-SEC-003`..`005` bloqueados + `MNT-SEC-007`/`008`: Supabase local sin `pg_net`/`net.*`, 10× ML `401` y 15× `/api/jobs/health` `401` registrados en `SecurityEvent`, entrega HMAC real end-to-end, aislamiento del worker ante URL inválida (`health=500`, `domain-events=200`) y rechazo de `169.254.169.254` en `release:verify`. |
| `pnpm test:e2e` y shards | La matriz previa certificó **181/181**. En esta rama la matriz completa terminó **178** pasados, **1** fallo por 404 de fotogramas R2 y **2** omitidos por dependencia serial, sin errores CSP; los 10 escenarios afectados/pendientes pasaron **10/10** en una ejecución aislada. Se conserva como fallo de fixture ajeno a estos IDs; la certificación global sigue abierta. |

Las suites originales no ejercitaban los exploits `001`..`008` ni las colisiones de fixtures. La certificación `001`..`008`/`MNT-QA-001` se conserva. Esta rama reproduce y remedia `009`..`012`, que quedan `[R]` con pruebas de nonce, DNS/rebinding, TOCTOU concurrente, formularios, idempotencia y supply-chain; la auditoría global sigue abierta.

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
