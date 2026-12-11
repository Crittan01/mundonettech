# Plan Maestro Vivo — MundoNetTech (`mundonettech.co`)

> **Workboard Nivel 0 (≤ 160 lín.).** Estados: `[ ]` pendiente · `[R]` en auditoría · `[x]` certificado. Expande solo la fase activa; compacta cerradas a 1 línea `✅`. Arquitectura en [`ARCHITECTURE.md`](ARCHITECTURE.md).

## 1. Mapa Ejecutivo de Hitos y Fases

| Hito | Fase | Alcance resumido | Estado |
| --- | --- | --- | :---: |
| **Hito 1 — Go-Live** | **Fases 0–4A (`F0.1`–`F4A.3`)** | Fundación/RLS/MFA `aal2`/Bóveda, Catálogo/R2/360°/3D/WAC, CMS/Legal/SEO, Checkout/IVA/Pagos/Envíos/DIAN, Operación/`3.500 UVT`/RMA/PQR/Gates. | `[x]` |
| **Hito 2 — Escala** | **Fases 4B–6 (`F4B.1`–`F6.4`)** | CRM 360 + B2B + Copiloto 0-PII, Lealtad + Lifecycle + Salud/Backups GPG/DR + Ayuda v2, Mercado Libre `MCO` + Meta Catalog/CAPI. | `[x]` |
| **Compuerta Código** | **Auditoría Integral (`A1`–`A10`)** | 3 cortes estructurales + 5 espejos `Admin ↔ Cliente` + UX/Ops, multi-agente 0-supuestos. | `[x]` |
| **Compuerta Producto** | **Madurez Productiva (`P1`–`P7`)** | Auth/Cookies (`P1`), Footer/Reseñas (`P2`), Catálogo/PDP (`P3`), Checkout/B2B (`P4`), UI `/admin` (`P5`), Cableado/Ayuda (`P6`), Certificación (`P7`) + Legal CO (`#65`). | `[x]` |
| **Compuerta UX** | **Ergonomía y *Poka-Yoke* (`U1`–`U6`)** | Kit `components/forms/` + `/admin/configuracion` (`U1`), Comercial (`U2`), Logística/Pagos/Posventa (`U3`), CRM/B2B/CMS/Gobierno (`U4`), Cliente (`U5`), Certificación (`U6`). | `[x]` |
| **Compuerta UX/UI** | **Admin + Capa Cliente 10/10 (`#79`–`#85`)** | 39 rutas planas (`#80`), Capacitación (`#81`), `/admin` Obsidian (`#84` · `ADR-072`) y Capa Cliente *KVIST + SOLUM* (`#85` · `ADR-073`). | `[x]` |
| **Compuerta Calle** | **Despliegue y Canales (`M1`–`M4`)** | `M1` Rodaje `:4010` ✅ · Sandbox local + `M2` Legal/`STG` · `M3` Go-Live `mundonettech.co` · `M4` Meta/ML `MCO`. | `[ ]` |
| **Hito 3 (Diferido)** | **Fase 7 — WhatsApp + Agente IA** | **Congelada hasta cerrar `M2`–`M4`:** Cloud API + Gemini TS + Inbox `/admin/whatsapp`. | `[ ]` |

---

## 2. Fase Activa — Sandbox Local y Compuerta Calle (`M2`–`M4`)

> Playbook de integraciones en [`INTEGRATIONS.md`](INTEGRATIONS.md); checklist de ambientes y release en [`OPERATIONS.md`](OPERATIONS.md) y [`COMPLIANCE.md`](COMPLIANCE.md).

- `[x]` ✅ **Fases 0–6 + `A1`–`A10` + `M1`–`V3` (`ADR-001`..`058`):** base retail/mayorista PG 17 + Next 16, RLS, CI SHA-pinned e identidad «Titanium & Electric Sky».
- `[x]` ✅ **Compuerta Producto (`P1`–`P7`, `#57`–`#64`) + Legal CO (`#65`):** Storefront + `/admin` + cableado vivo + identidad legal en BD sin PII en Git (`112` E2E WCAG AA, OWASP, `k6`, Lighthouse `98–100`).
- `[x]` ✅ **Compuerta UX (`U1`–`U6`, `#70`–`#77`, `ADR-066`..`071`):** 16 controles `components/forms/`, 100 % Admin/Cliente *Poka-Yoke*, migración `53` y guarda AST `guard:ux-poka-yoke`.
- `[x]` ✅ **Certificación vertical en vivo (Cortes 1–5, `#96`–`#105` + Corte 5, `ADR-074`–`077`):** PDP/360°/3D/AR, Home/PLP/comparador, carrito/checkout/pagos, cuenta/posventa/B2B/legal y seguridad/gobierno/salud/DR/canales/RFM/`release:verify`.
- `[x]` ✅ **Seguridad acotada (`MNT-SEC-001`..`006` + `MNT-QA-001`, `ADR-079`–`080`):** envío sellado, Turnstile/cuotas, COD/Aveonline exacto, Wompi alojado sin script/PII/CSP, cuotas PG17 en webhooks y APIs públicas, telemetría unitaria deduplicada y aislamiento E2E certificados.
- `[R]` **Seguridad acotada (`MNT-SEC-007`/`008`, `ADR-081`):** rol runtime NOLOGIN/LOGIN separado, mínimo privilegio verificado en release y alertas externas HMAC con traza de firmas, concurrencia e idempotencia; pendiente auditoría independiente. `MNT-SEC-009`..`012` siguen abiertos.
- `[ ]` **Sandbox local (`LOCAL` `:4010`):** pruebas reales R2/Turnstile, Resend/Svix, Wompi, Aveonline y Mercado Libre `MCO` sandbox vía bóveda `/admin/integraciones`.
- `[ ]` **`M2` — Legal definitivo y ambiente `STG`:** identidad empresarial real en BD, despliegue `STG` aislado (`develop`) y `release:verify`.
- `[ ]` **`M3`–`M4` — Go-Live `mundonettech.co` y Canales PRD:** promoción humana `develop → production`, Meta/Mercado Libre PRD y habilitación de `Fase 7`.

---

## 3. Handoff

- **Siguiente:** **Auditor** para `MNT-SEC-007`/`008` en `fix/security-audit-remediation`; después, **Implementador** para `MNT-SEC-009`..`012` en otro cambio acotado.
- **Leer:** `AGENTS.md`, `docs/STATE.md`, `docs/PLAN.md`, `docs/SECURITY_AUDIT.md`, `docs/INTEGRATIONS.md`, `docs/OPERATIONS.md` y `docs/SECURITY.md`.
- **Base certificada:** `137` tablas PG 17 (`61` mig.), `2.377` RLS/Data API, `196` Server Actions / `238` handlers. `MNT-SEC-001`..`006` y `MNT-QA-001` certificados `[x]`; `MNT-SEC-007`/`008` implementados `[R]`; `MNT-SEC-009`..`012` y la certificación global siguen abiertos.
