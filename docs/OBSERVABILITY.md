# Observabilidad, Salud, Schedulers y Runbooks — MundoNetTech

> **Documento vivo de Nivel 1.** Documenta las sondas de salud, los 5 schedulers operativos, los registros de trazabilidad y auditoría, el esquema de respaldos GPG + simulacros DR y los procedimientos de respuesta ante incidentes.

## 1. Sondas de salud y panel `/admin/salud`

- **`GET /api/health/live`:** confirma que el proceso Node.js standalone responde (`200 OK`, cabeceras `no-store`, `nosniff`, `noindex`, sin exponer versiones ni detalles internos).
- **`GET /api/health/ready`:** valida conectividad a PostgreSQL 17, la cadena exacta de migraciones requeridas en `REQUIRED_SCHEMA_MIGRATIONS` (`65` en HEAD, `missingRequiredMigrations = 0`) sin pasos fallidos/revertidos, presencia activa de `enforce_rls_on_new_table`/`revoke_postgrest_on_new_function` y, en `STG`/`PRD`, identidad runtime no superusuario `app_runtime`. Devuelve `503` ante cualquier anomalía o esquema atrasado.
- **Panel `/admin/salud`:** protegido por `aal2` + permiso `audit:read`. Presenta serie de disponibilidad (`HealthUptimeStrip`), estado de jobs, outbox, alertas `health.*`, último respaldo cifrado (`BackupRun`) y vigencia mensual del simulacro DR (`DisasterRecoveryDrill`), sin exponer URLs de conexión, hashes ni nombres de objetos sensibles.

## 2. Los 5 schedulers operativos (`/api/jobs/*`)

Todos responden `no-store` con contadores agregados (cero PII), verifican `Authorization: Bearer <SECRET>` en tiempo constante y en `STG`/`PRD` deben enrutar por borde verificado (`VERCEL=1` o `TRUSTED_PROXY=cloudflare`):

| Endpoint | Frecuencia sugerida | Secreto y actor | Responsabilidad principal |
| --- | :---: | --- | --- |
| `POST /api/jobs/orders` | Cada 5–10 min | `ORDER_CRON_SECRET` + `CRM_JOB_ACTOR_ID` (`crm:suppress`) | Expira carritos y reservas `UNPAID` vencidas (sin cancelar COD reportados ni pagos parciales), materializa `FiscalWatchSnapshot` diario (`3.500 UVT`), vence propuestas B2B, refresca segmentos/journeys, ejecuta retención CRM (24 meses), purga `IdempotencyKey`/`OperationRateLimit` y sincroniza notificaciones. |
| `POST /api/jobs/cms-publish` | Cada 5 min | `CMS_CRON_SECRET` + `CMS_JOB_ACTOR_ID` (`content:write`) | Publica atómicamente versiones y páginas CMS vencidas usando reloj PG, difiere páginas sin bloques publicables e invalida tags `cms`, `seo`, `sitemap` y `cms:page:<slug>`. |
| `POST /api/jobs/domain-events` | Cada 1–2 min | `DOMAIN_WORKER_CRON_SECRET` | Reclama lotes acotados de `DomainOutbox` (con lease, backoff y dead-letter), ejecuta fulfillments/guías Aveonline, correos Resend, DIAN, Meta CAPI y alertas HMAC on-call. |
| `POST /api/jobs/health` | Cada 5 min | `HEALTH_CRON_SECRET` | Captura salud/respaldo/DR, abre/resuelve alertas `health.*` sin mutar su identidad y evalúa reglas externas de seguridad cuando el canal está configurado. |
| `POST /api/jobs/channels` | Cada 5 min | `CHANNEL_CRON_SECRET` + `CHANNEL_JOB_ACTOR_ID` (`integrations:write`) | Renueva tokens OAuth Mercado Libre (sin reutilizar `refresh_token` incierto), procesa packs/órdenes/envíos y sincroniza publicaciones y stock. |

## 3. Trazabilidad, auditoría y vigilancia de negocio

- **`DomainOutbox` (0-PII):** desacopla efectos externos de las transacciones de pedido/pago. Ningún evento almacena nombres, correos, teléfonos ni direcciones; el worker consulta datos mínimos bajo demanda.
- **`AdminActionLog`:** registro inmutable de toda mutación administrativa con actor, objetivo, `requestId`, hashes IP/UA, `before/after` saneado y bandera `selfDealing`.
- **`SecurityEvent`:** eventos de autenticación fallida, bloqueos, abuso de cuotas, invalidación de sesiones, rechazos `401`/`500` de `/api/jobs/*` (`SCHEDULER_AUTH_FAILED`/`APPLICATION_ERROR`) y anomalías de webhook (deduplicados por minuto con `occurrences` monotónico), inspeccionables en `/admin/auditoria?tab=eventos` con `audit:read` sin PII ni hashes. Checkout registra `CHECKOUT_CONFIRM_CAPTCHA_FAILED` y `CHECKOUT_CONFIRM_RATE_LIMITED` con códigos de operación cerrados y hashes de contexto; nunca incluye token CAPTCHA, ofertas, correo, documento, dirección ni payload. Wompi/Resend/Mercado Libre persisten `WEBHOOK_{WOMPI,RESEND,MERCADO_LIBRE}_SIGNATURE_REJECTED` únicamente ante fallos reales de autenticación/firma (`INVALID_SIGNATURE` o cuenta no autorizada en Mercado Libre), nunca ante JSON malformado (`400` en Mercado Libre) ni ante errores de payload posteriores a un HMAC válido en Resend con múltiples secretos; la obtención del cliente de BD en telemetría de webhooks y schedulers (`scheduler-events.ts`/`webhook-events.ts`) se evalúa dentro del aislamiento `try/catch` para no degradar respuestas `401`/`429`/`500`. Las cuotas usan `*_RATE_LIMITED` y los 500 de webhooks y schedulers alimentan `APPLICATION_ERROR`.
- **Vigilancia fiscal `3.500 UVT` (`/admin/finanzas`):** `UvtThresholdMeter` y `FiscalWatchSnapshot` diario monitorean ingresos acumulados frente al tope de `NO_RESPONSABLE_IVA` para planear con anticipación la transición a `RESPONSABLE_IVA` + DIAN.
- **Notificaciones operativas (`Notification` / `NotificationRead`):** contador vivo en el sidebar de `/admin` filtrado estrictamente por RBAC (fallos de outbox, pagos inciertos, stock bajo, SLA de PQR/retracto, alertas de salud). `payments.review` deduplica `payment-cod-risk:<orderId>` mientras `codRiskStatus=PENDING_REVIEW`, enlaza al detalle del pedido y se resuelve al aprobar/rechazar en la próxima sincronización; no contiene hashes ni PII.
- **Embudo Storefront (`POST /api/metrics/funnel`):** telemetría *first-party* no autoritativa, bloqueada por defecto hasta que el visitante acepte cookies *Analíticas*. Cada petición contiene un solo evento y UUID; el servidor aplica 60/min/IP distribuida y deduplica durante siete días con hashes en `IdempotencyKey`, sin contadores agregados del cliente, cookies analíticas ni PII. Los pedidos confirmados y pagados del tablero provienen de las transacciones de dominio, no de este endpoint.

### Canal externo de seguridad y on-call

`POST /api/jobs/health` evalúa las reglas tras sincronizar notificaciones cuando existen `SECURITY_ALERT_WEBHOOK_URL` y `SECURITY_ALERT_WEBHOOK_SECRET`; `POST /api/jobs/domain-events` despacha `security.alert.dispatch.v1`. Se evalúan ventanas cerradas con 24 h de catch-up usando reloj PostgreSQL; `occurrences` conserva ráfagas del mismo sujeto/minuto y el outbox deduplica por regla/ventana, incluso con múltiples procesos.

| Regla | Umbral | Severidad |
| --- | ---: | --- |
| `WEBHOOK_SIGNATURE_SPIKE` | 5 firmas inválidas / 5 min | `CRITICAL` |
| `AUTH_FAILURE_SPIKE` | 10 rechazos de autenticación (admin/cliente/captcha/schedulers) / 5 min | `CRITICAL` |
| `RATE_LIMIT_SPIKE` | 20 eventos de cuota / 5 min | `WARNING` |
| `APPLICATION_ERROR_SPIKE` | 3 errores 500 de webhooks/schedulers / 5 min | `CRITICAL` |
| `PAYMENT_ANOMALY_OPEN` | ≥1 `payments.review`/`payments.partial-review` abierta | `WARNING`/`CRITICAL` |

El receptor HTTPS debe aceptar JSON `security-alert.v1` con `alertId`, `rule`, `environment`, `severity`, `count`, `windowStartedAt`, `windowSeconds`, `runbook` y `text` generado desde códigos cerrados. Cabeceras: `Idempotency-Key`/`x-security-alert-id`, `x-security-alert-timestamp` y `x-security-alert-signature = sha256=<HMAC(timestamp + "." + cuerpo)>`. Debe verificar HMAC, responder 2xx y deduplicar por `alertId`; una anomalía persistente puede recordarse en otra ventana. No transporta payloads, IP, hashes, correos, documentos, credenciales ni URL internas. La sonda `CHANNEL_PROBE` de `release:verify` usa el mismo camino y debe ser visible al responsable on-call antes de attestar `RELEASE_ALERT_CHANNEL_VERIFIED=YES`.

## 4. Respaldos cifrados y simulacro DR

- **Respaldo diario (`pnpm backup:create`, cada ≤ 24 h):** toma advisory lock por ambiente, verifica inventario de `R2_RECOVERY_BUCKETS`, ejecuta `pg_dump` custom → GPG AES-256 (`--passphrase-fd 3`) → subida multipart R2 de 8 MiB en streaming (sin acumular en memoria) y sella manifiesto SHA-256 en `BackupRun=SUCCEEDED`.
- **Simulacro mensual (`pnpm dr:drill`):** toma el último respaldo exitoso `≤ 36 h`, valida manifiesto y lectura de todos los buckets, crea una base temporal `mnt_dr_*` en `DR_DATABASE_URL` (host aislado fuera de loopback), restaura por streaming (`--no-owner --no-privileges`), reaplica `reconcileRuntimeDatabasePosture`, verifica todas las relaciones `public`/`auth`, todas las migraciones requeridas (`REQUIRED_SCHEMA_MIGRATIONS`), `verifyRuntimeRolePosture` (`0` hallazgos) y operación real bajo `SET LOCAL ROLE "app_runtime"` (`SELECT` en `"Order"` y `"_prisma_migrations"` exitosos; `TEMP`, `auth.users`, `INSERT` en `"_prisma_migrations"` y DDL bloqueados con `42501`), elimina la base temporal y sella `DisasterRecoveryDrill`. Usar `pnpm dr:drill -- --force` para ejercicios fuera de calendario.

## 5. Runbooks operativos ante incidentes

### Runbook 1 — Eventos atascados o dead-letter en `DomainOutbox`
1. Revisa `/admin/salud` y las notificaciones `health.*` para identificar el tipo de evento fallido (correo, guía Aveonline, CAPI, DIAN).
2. Verifica que el proveedor correspondiente tenga credencial vigente en `/admin/integraciones` y que el cron `POST /api/jobs/domain-events` esté recibiendo `200 OK`.
3. Si hubo incertidumbre de red en un pago o despacho CAPI, ejecuta la conciliación explícita con step-up MFA desde `/admin/pagos` o `/admin/integraciones` antes de reintentar (nunca dupliques cobros ni guías manualmente).

### Runbook 2 — Webhook rechazado o desincronizado (Wompi / Resend / Mercado Libre)
1. Inspecciona `SecurityEvent` en `/admin/auditoria?tab=eventos` por `WEBHOOK_*_SIGNATURE_REJECTED`; verifica `provider` + `INVALID_SIGNATURE` y si el pico generó `WEBHOOK_SIGNATURE_SPIKE` en el canal on-call. Nunca busques payloads o secretos en esos eventos.
2. Confirma que `INTEGRATION_ENVIRONMENT` y la credencial activa en bóveda correspondan al ambiente exacto (`LOCAL`/`STG`/`PRD`) y que el secreto del webhook en el proveedor coincida con la bóveda.
3. En Wompi o Mercado Libre, dispara conciliación activa desde el panel operativo (`/admin/pagos` o `/admin/canales`) para sincronizar estados faltantes sin perder idempotencia.

### Runbook 3 — `/api/health/ready` devuelve `503` o falla una migración Prisma
1. Conserva los logs completos del despliegue y **detén cualquier promoción** (`develop → production`).
2. Verifica conectividad de `DATABASE_URL` y estado de migraciones (`pnpm db:validate`).
3. **Nunca edites migraciones ya aplicadas ni ejecutes resets destructivos.** Si una migración quedó incompleta, corrige la causa raíz y despliega una nueva migración correctiva hacia adelante; si el fallo fue de aplicación, restaura el artefacto `standalone` previo.

### Runbook 4 — Rotación de secretos o sospecha de compromiso
1. Rota de inmediato el secreto afectado en el gestor del ambiente (`SESSION_TIMEOUT_SECRET`, `*_CRON_SECRET`, `R2_*`, `SUPABASE_SERVICE_ROLE_KEY`).
2. Para credenciales en bóveda, añade una nueva versión en `INTEGRATION_CREDENTIAL_KEYS_<ENV>`, incrementa `INTEGRATION_CREDENTIAL_ACTIVE_KEY_VERSION_<ENV>` y rota las credenciales desde `/admin/integraciones` con MFA reciente.
3. Revoca sesiones administrativas desde `/admin/seguridad`, audita `AdminActionLog` y `SecurityEvent`, y documenta la contención (Ley 1581).

### Runbook 5 — Restauración ante desastre (DR)
1. Confirma el último manifiesto `SUCCEEDED` en el bucket privado `R2_BACKUP_*` y su hash SHA-256.
2. Verifica la integridad ejecutando `pnpm dr:drill -- --force` contra una instancia PostgreSQL 17 limpia en `DR_DATABASE_URL`.
3. Restaura hacia la nueva base destino vía GPG streaming → `pg_restore --no-owner --no-privileges`, ejecuta `pnpm db:provision-runtime` (que aplica `reconcileRuntimeDatabasePosture` para restaurar ACLs mínimas de `app_runtime`), valida `pnpm --filter @mundonettech/db verify-security-posture` y confirma lectura operativa como `app_runtime` + `GET /api/health/ready` en `200 OK` antes de reabrir tráfico.

### Runbook 6 — Proximidad al umbral `3.500 UVT` (transición a `RESPONSABLE_IVA`)
1. Ante alerta en `/admin/finanzas` (`UvtThresholdMeter`), coordina con contador la actualización del RUT ante la DIAN y la habilitación del proveedor autorizado de facturación electrónica.
2. Carga la credencial DIAN en `/admin/integraciones` y actualiza `taxRegime = RESPONSABLE_IVA` en `/admin/configuracion` (pestaña *Fiscal y Operación*, con step-up MFA).
3. El cambio invalida `storefront:settings` y `legal` al instante: las nuevas órdenes aplican las reglas de IVA dual (`50`/`22 UVT`) y `/legal/terminos-y-condiciones` refleja automáticamente el nuevo régimen.


### Runbook 7 — Riesgo COD pendiente o pico de abuso de checkout
1. En `/admin/hoy`, abre la alerta `payments.review` y revisa en `/admin/pedidos/[id]` motivo, órdenes abiertas, entregas reconciliadas y antecedentes; los hashes nunca se muestran. Aprueba solo con reserva vigente e identidad/operación verificadas, o rechaza para cancelar el COD abierto.
2. Si hay picos `CHECKOUT_CONFIRM_CAPTCHA_FAILED`/`RATE_LIMITED`, confirma primero que el origen solo admita tráfico del proxy verificado. No desactives Turnstile ni eleves cuotas como primera respuesta; correlaciona por hash/minuto sin intentar reconstruir PII.
3. Si Aveonline deja una transportadora sin COD, comprueba la evidencia sandbox de cotización y el recaudo exacto. No fuerces `codEligible`: una respuesta ambigua o fallback estimado debe permanecer no elegible.


### Runbook 8 — Alerta externa o sonda on-call fallida
1. Verifica que el receptor haya validado HMAC y respondido 2xx; correlaciona `alertId`/`Idempotency-Key` sin compartir el secreto. Si `release:verify` falla en `release.alertChannelDelivery`, detén la promoción y no attestes recepción.
2. Ante `WEBHOOK_SIGNATURE_SPIKE`, aplica el Runbook 2 y revisa origen/proxy verificado. Ante `AUTH_FAILURE_SPIKE` o `RATE_LIMIT_SPIKE`, conserva Turnstile/cuotas y contén por el borde; no reconstruyas identidades desde hashes.
3. Ante `APPLICATION_ERROR_SPIKE`, revisa los logs sanitizados y la salud standalone. Ante `PAYMENT_ANOMALY_OPEN`, abre `/admin/hoy` y concilia con MFA; no captures ni generes guías desde la alerta.
4. Si el outbox reintenta, conserva el mismo `alertId`; si agota intentos, restaura el canal y ejecuta `release:verify`: tras la sonda 2xx, `recoverFailed` crea un outbox nuevo con el mismo `alertId` y registra `SECURITY_ALERT_RECOVERY_QUEUED`. Conserva el dead-letter como evidencia, sin reabrirlo ni editar manualmente su estado. Documenta responsable, hora de recepción y resolución.
