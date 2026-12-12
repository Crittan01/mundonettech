# Guía Operativa de Integraciones Externas y Sandbox — MundoNetTech

> **Documento vivo de Nivel 1.** Detalla la configuración real de cada proveedor externo, qué secretos viven en variables de entorno frente a la bóveda cifrada (`IntegrationCredential`), las URLs exactas de webhooks/callbacks y el playbook para probar **100 % en `LOCAL` (\$0 infra cloud)** antes de aprovisionar `STG` (`M2`) y `PRD` (`M3`–`M4`). Contratos de código en [`packages/integrations/README.md`](../packages/integrations/README.md).

## 1. Regla de almacenamiento de secretos (nunca en Git)

| Capa | Dónde vive | Qué guarda |
| --- | --- | --- |
| **Variables de entorno** | `apps/web/.env.local` (`0600`, gitignored) en `LOCAL`; gestor de secretos del hosting en `STG`/`PRD` | `DATABASE_URL`, `DIRECT_URL`, `SUPABASE_*`, `R2_*`, `TURNSTILE_*`, `SESSION_TIMEOUT_SECRET`, `*_PEPPER`, `SECURITY_ALERT_WEBHOOK_*`, `INTEGRATION_CREDENTIAL_KEYS_*`, `*_CRON_SECRET`, `BACKUP_GPG_PASSPHRASE`, `BANK_TRANSFER_INSTRUCTIONS`. |
| **Bóveda cifrada en PG (`IntegrationCredential`)** | `/admin/integraciones` (cifrado autenticado `AES-256-GCM`, RLS *deny-by-default*, MFA `aal2` + step-up `≤ 10 min`) | Credenciales por ambiente (`LOCAL`/`STG`/`PRD`) de **Wompi**, **Aveonline**, **Resend/Svix**, **Mercado Libre `MCO`**, **Meta CAPI**, **DIAN** y **Gemini** (Copiloto B2B). |
| **Identidad pública del operador** | `/admin/configuracion` (`StoreSettings.storefrontConfig.legalIdentity`) | Nombre completo del titular/razón social, NIT/RUT, dirección judicial, WhatsApp real y correos visibles (nunca versionados en Git). |

## 2. Matriz por proveedor externo

### 2.1 Cloudflare (DNS, R2, Turnstile y túnel `cloudflared`)
- **DNS (`mundonettech.co`):** administra registros A/CNAME del dominio principal, registros SPF/DKIM/DMARC de correo y proxy TLS estricto.
- **Cloudflare R2 (dos buckets independientes por ambiente):**
  - *Medios:* imágenes AVIF/WebP, Spin 360° y modelos 3D (`.glb`/`.usdz`) con origen público HTTPS en `NEXT_PUBLIC_MEDIA_BASE_URL` / `MEDIA_BASE_URL`.
  - *Respaldos privado (`R2_BACKUP_*`):* sin acceso público, dedicado a volcados cifrados GPG AES-256 (`pnpm backup:create`) y verificado en `pnpm dr:drill`.
- **Cloudflare Turnstile:** en `LOCAL` acepta claves de prueba (`1x00000000000000000000AA`) con paridad entre `localhost:4010` y `127.0.0.1:4010`; en `STG`/`PRD` exige llaves reales y `TURNSTILE_EXPECTED_HOSTNAME` en modo *fail-closed*. Además de autenticación/B2B, el checkout exige la acción propia `checkout_confirm`; Origin no la sustituye y las cuotas distribuidas siguen siendo obligatorias.
- **Túnel HTTPS gratuito para pruebas en `LOCAL`:** para recibir webhooks reales (Wompi, Svix, Mercado Libre) o OAuth callbacks sobre `:4010` sin montar Vercel todavía, ejecuta un túnel `cloudflared` apuntando un subdominio estable de prueba (ej. `dev.mundonettech.co` → `http://127.0.0.1:4010`) y ajusta temporalmente `SITE_URL` en `.env.local`.

### 2.2 Resend, Svix y correos `@mundonettech.co`
- **Cuatro direcciones operativas recomendadas:**
  - `servicioalcliente@mundonettech.co` — atención al consumidor, pedidos, garantías, retractos y PQR.
  - `privacidad@mundonettech.co` — exclusivo Ley 1581 / Hábeas Data.
  - `pedidos@mundonettech.co` — remitente transaccional automático vía Resend (con `Reply-To: servicioalcliente@mundonettech.co`).
  - `empresas@mundonettech.co` — leads y cotizaciones mayoristas/B2B.
- **Recepción y respuesta a \$0:** Cloudflare Email Routing reenvía correos entrantes pero no es SMTP saliente. Para recibir y responder desde `@mundonettech.co` sin costo inicial: **Zoho Mail Free** (buzones en `@mundonettech.co`) + **Resend** en un subdominio de envío (ej. `mail.mundonettech.co`) para no colisionar registros MX, o bien Cloudflare Email Routing + SMTP de Resend en Gmail.
- **Webhook y bajas:** configura `POST {SITE_URL}/api/webhooks/resend` con el secreto Svix en bóveda. El sistema genera enlaces `List-Unsubscribe` RFC 8058 en `GET|POST /email/baja/[token]`.
- **Guarda de seguridad en pruebas:** `EMAIL_SEND_DISABLED=1` bloquea cualquier envío externo durante pruebas automatizadas (solo Mailpit `:54424`). Para probar envíos reales en `LOCAL` con `make dev`, esa variable debe estar ausente.
- **Endpoint y DNS:** fuera de `LOCAL`, `apiUrl` solo acepta `https://api.resend.com/...`. Cada conexión valida y fija todas las IP resueltas, bloquea DNS rebinding, redes privadas/especiales, IPv4-mapeado y NAT64, y conserva TLS/SNI. Los fixtures loopback requieren `allowLoopback` explícito en el cliente `LOCAL`.

### 2.3 Wompi (Pagos electrónicos) + COD y Crédito de tienda
- **Ambientes:** credencial `wompi` en `/admin/integraciones` con `mode: "sandbox"` (`https://sandbox.wompi.co`) en `LOCAL`/`STG` y `mode: "prod"` (`https://production.wompi.co`) en `PRD`.
- **Webhook:** `POST {SITE_URL}/api/webhooks/wompi` (verifica firma criptográfica de eventos, idempotencia por `eventKey`, captura y emisión de evento `DomainOutbox` sin PII).
- **Reembolsos y COD:** reembolsos y conciliaciones COD se operan desde `/admin/pagos` con step-up MFA. La disponibilidad de Contraentrega (COD) se activa o desactiva en vivo en `/admin/configuracion` y actualiza simultáneamente Footer, PDP y Checkout, pero el toggle no garantiza elegibilidad logística ni aprobación de riesgo. El límite de órdenes abiertas se aplica por identidad antes de reservar; importe alto/historial negativo abre `payments.review` y requiere aprobar o rechazar desde `/admin/pedidos/[id]`. Mientras esté pendiente no se extiende la reserva ni se permite picking/guía.

### 2.4 Aveonline y Entrega Propia en Bogotá
- **Entrega propia en Bogotá:** administrada en `/admin/logistica` (`LocalDeliveryZone`) con localidades/municipios DANE, tarifa en `$ COP`, umbral de envío gratis, hora de corte `HH:MM` y promesa de entrega; se habilita/deshabilita en `/admin/configuracion`.
- **Aveonline (envíos nacionales):** tráfico 100 % saliente (no requiere túnel en `LOCAL`). Carga credenciales de pruebas en `/admin/integraciones` (`provider: "aveonline"`) para cotizar y generar guías multi-bulto reales desde `/admin/logistica` o vía `/api/jobs/domain-events`. Fuera de `LOCAL`, autenticación, guías y consulta solo aceptan `app.aveonline.co` y el transporte aplica DNS pinning antes del socket. La cotización conserva valor declarado, modo/recaudo y transportadora en la clave de fallback. COD solo se habilita con respuesta estricta y recaudo exacto `mercancía + envío`; caché estimada o campos ambiguos lo inhabilitan. Antes de usar COD con una cuenta/transportadora nueva, valida en sandbox que devuelve la evidencia exigida (`contraentrega`, `valoracion`, `valorTotal`, `valorOtrosRecaudos`, `valorrecaudo` exacto y cuadre) sin crear guías ni cobros reales; si no la confirma o omite `valorrecaudo`, el sistema permanece no elegible por diseño.

### 2.5 Mercado Libre (`MCO`)
- **OAuth 2.0 PKCE:** registra en la aplicación de Mercado Libre Colombia el callback `{SITE_URL}/api/channels/mercado-libre/oauth/callback`.
- **Webhook firmado:** `{SITE_URL}/api/webhooks/mercado-libre` suscrito a `orders_v2`, `packs` y `shipments` (firma validada con el `client_secret` cifrado de cada cuenta; sin modo sin firma en `STG`/`PRD`).
- **Sincronización:** `POST /api/jobs/channels` (cada 5 min) renueva tokens, ingiere packs/órdenes/envíos y sincroniza publicaciones User Products y stock. En `LOCAL` funciona con cuentas test usando túnel HTTPS `cloudflared`.

### 2.6 Meta Catalog, Meta Conversions API (CAPI) y Google Merchant
- **Feeds públicos (`x-robots-tag: noindex`):**
  - `GET /api/feeds/meta-catalog` (CSV por variante elegible con imagen, COP, inventario, GTIN/MPN y peso real; refresco manual con MFA en `/admin/integraciones`).
  - `GET /api/feeds/google-merchant` (RSS 2.0 XML con namespace Google; envío e impuestos se configuran en Merchant Center).
- **Meta CAPI:** despacho 100 % server-to-server desde `/api/jobs/domain-events` únicamente cuando existe consentimiento `ADVERTISING` previo al pago y vigente al despacho, con deduplicación por `event_id` y reconciliación MFA ante incertidumbre. Puede probarse directo en `LOCAL` usando *Test Event Code* de Events Manager.

### 2.7 Canal on-call de seguridad
- **Receptor HTTPS firmado:** configura `SECURITY_ALERT_WEBHOOK_URL` + `SECURITY_ALERT_WEBHOOK_SECRET` (32 bytes independientes). El contrato `security-alert.v1`, HMAC y deduplicación están en `docs/OBSERVABILITY.md`; no se envían PII, payloads ni secretos. El hostname personalizado queda sujeto a validación de todas sus IP en la conexión, sin redirects ni acceso a redes privadas fuera de `LOCAL`.
- **Simulacro:** `release:verify` envía `CHANNEL_PROBE` por el dispatcher real y exige 2xx. Confirma también su visibilidad al responsable antes de marcar `RELEASE_ALERT_CHANNEL_VERIFIED=YES`; un fixture local no acredita el canal STG/PRD.

### 2.8 DIAN UBL 2.1 y Gemini Copiloto B2B (0-PII)
- **DIAN:** mientras la operación siga en `NO_RESPONSABLE_IVA` (`< 3.500 UVT`), se emiten comprobantes comerciales no fiscales (`/recibo/[token]`). Al activar `RESPONSABLE_IVA`, `InvoiceProvider` transmite facturas UBL 2.1 y notas crédito con CUFE/CUDE usando la credencial del proveedor autorizado en bóveda.
- **Gemini (Copiloto B2B):** credencial en bóveda; el payload elimina toda PII antes de salir hacia el modelo y cada corrida queda auditada en `OpportunityCopilotRun`.

## 3. Playbook de pruebas Sandbox en `LOCAL` (\$0 infra cloud)

1. **Identidad legal en local:** inicia `make db-start && make dev`, ingresa a `/admin/configuracion` con MFA `aal2` y guarda tu titular/NIT/dirección/WhatsApp real (en PG local, nunca en Git).
2. **Cloudflare + R2 + Correos:** conecta `mundonettech.co` en Cloudflare, crea buckets R2 de pruebas, verifica dominio en Resend y prueba subida de imagen/360° y correo real desde `:4010`.
3. **Salientes sin túnel:** carga credenciales sandbox de **Aveonline** y **Meta CAPI** (*Test Event Code*) en `/admin/integraciones` y valida cotización/guía y evento CAPI de prueba.
4. **Entrantes con túnel `cloudflared`:** expón `127.0.0.1:4010` en un subdominio HTTPS temporal, registra webhooks de **Wompi Sandbox**, **Resend/Svix** y callback/webhook de **Mercado Libre `MCO` cuentas test**, y completa un ciclo real de compra → webhook → despacho → correo → reembolso.
5. **Solo tras validar los pasos 1–4:** avanza a **`M2`** (aprovisionamiento de Supabase STG + Vercel Preview + `release:verify`).
