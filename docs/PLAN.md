# Plan Maestro Vivo — MundoNetTech (`mundonettech.co`)

> **Workboard Nivel 0 (≤ 160 lín.).** Estados: `[ ]` pendiente · `[R]` en auditoría · `[x]` certificado. Expande solo la fase activa; compacta cerradas a 1 línea `✅`. Arquitectura en [`ARCHITECTURE.md`](ARCHITECTURE.md).

## 1. Mapa Ejecutivo de Hitos y Fases

| Hito | Fase | Alcance resumido | Estado |
| --- | --- | --- | :---: |
| **Hito 1 — Go-Live** | **Fases 0–4A (`F0.1`–`F4A.3`)** | Fundación/RLS/MFA `aal2`/Bóveda, Catálogo/R2/360°/3D/WAC, CMS/Legal/SEO, Checkout/IVA/Pagos/Envíos/DIAN, Operación/`3.500 UVT`/RMA/PQR/Gates. | `[x]` |
| **Hito 2 — Escala** | **Fases 4B–6 (`F4B.1`–`F6.4`)** | CRM 360 + B2B + Copiloto 0-PII, Lealtad + Lifecycle + Salud/Backups GPG/DR + Ayuda v2, Mercado Libre `MCO` + Meta Catalog/CAPI. | `[x]` |
| **Compuerta Código** | **Auditoría Integral (`A1`–`A10`)** | 3 cortes estructurales + 5 espejos `Admin ↔ Cliente` + UX/Ops, multi-agente 0-supuestos. | `[x]` |
| **Compuerta Producto** | **Madurez Productiva (`P1`–`P7`)** | P0 Auth + Chrome/Cookies (`P1`), Footer/Reseñas/Banners (`P2`), Catálogo/PDP (`P3`), Checkout/Cuenta/B2B (`P4`), UI `/admin` (`P5`), Cableado vivo + Ayuda (`P6`), Certificación (`P7`) + Legal CO (`#65`). | `[x]` |
| **Compuerta UX** | **Ergonomía y *Poka-Yoke* (`U1`–`U6`)** | Kit `components/forms/` + `/admin/configuracion` Tabs (`U1`), Comercial (`U2`), Logística/Pagos/Posventa (`U3`), CRM/B2B/CMS/Gobierno (`U4`), Capa Cliente 100 % (`U5`), Certificación (`U6`). | `[x]` |
| **Compuerta Calle** | **Despliegue y Canales (`M1`–`M4`)** | `M1` Rodaje `:4010` ✅ · Sandbox local + `M2` Legal/`STG` · `M3` Go-Live `mundonettech.co` · `M4` Meta/ML `MCO`. | `[ ]` |
| **Hito 3 (Diferido)** | **Fase 7 — WhatsApp + Agente IA** | **Congelada hasta cerrar `M2`–`M4`:** Cloud API + Gemini TS + Inbox `/admin/whatsapp`. | `[ ]` |

---

## 2. Fase Activa — Sandbox Local y Compuerta Calle (`M2`–`M4`)

> Contrato UX cerrado en [`UX_POKA_YOKE_CONTRACT.md`](UX_POKA_YOKE_CONTRACT.md); checklist operativo de ambientes y release en [`OPERATIONS.md`](OPERATIONS.md) y [`COMPLIANCE.md`](COMPLIANCE.md).

- `[x]` ✅ **Fases 0–6 + Auditoría `A1`–`A10` + `M1`–`V3` (`ADR-001`..`058`):** plataforma base retail/mayorista PG 17 + Next 16, RLS, CI SHA-pinned e identidad «Titanium & Electric Sky».
- `[x]` ✅ **Compuerta Producto (`P1`–`P7`, PRs `#57`–`#64`) + Cierre Legal CO (`#65`):** Storefront + 45 rutas `/admin` + cableado vivo + identidad legal en BD sin PII en Git (`112` E2E WCAG AA, OWASP, `k6`, Lighthouse `98–100`).
- `[x]` ✅ **Compuerta UX & *Poka-Yoke* (`U1`–`U6`, PRs `#70`, `#72`, `#73`, `#74`, `#76`, `#77`, `ADR-066`..`071`):** kit `components/forms/` (16 controles), 100 % Admin y Cliente *Poka-Yoke*, migración `53` (documento DIAN), guarda AST `guard:ux-poka-yoke` sobre `316` fuentes UI, `2.562` pruebas y `171` E2E WCAG 2.1 AA.
- `[ ]` **Sandbox local (`LOCAL` `:4010`):** pruebas reales de integraciones externas (Cloudflare R2/Turnstile, Resend/Svix, Wompi sandbox, Aveonline sandbox, Mercado Libre `MCO` sandbox) vía bóveda cifrada `/admin/integraciones`.
- `[ ]` **`M2` — Legal definitivo y ambiente `STG`:** validar identidad empresarial real en BD, despliegue `STG` aislado (`develop`) y `release:verify` previo a producción.
- `[ ]` **`M3`–`M4` — Go-Live `mundonettech.co` y Canales PRD:** promoción humana `develop → production`, activación Meta/Mercado Libre PRD y habilitación de `Fase 7`.

---

## 3. Handoff

- **Siguiente:** **Sandbox local + Implementador `M2` (`STG`)** tras cerrar 100 % la Compuerta UX `U1`–`U6` (`#77`) en `develop`. Partir de `develop` limpio (`git checkout develop && git pull --ff-only origin develop`) y seguir [`OPERATIONS.md`](OPERATIONS.md) y [`COMPLIANCE.md`](COMPLIANCE.md) para validar proveedores sandbox en `LOCAL` y habilitar `M2` (`STG`).
- **Leer:** `AGENTS.md`, `docs/STATE.md`, `docs/PLAN.md`, `docs/OPERATIONS.md`, `docs/COMPLIANCE.md`, `docs/SECURITY.md` y `docs/DECISIONS.md`.
- **Certificado (`U6`, `#77`, `ADR-071`):** `849` AST, `316` fuentes UI *Poka-Yoke*, `2.562` pruebas, `2.343` RLS (`135` tablas/`53` mig./`601` CHECK), `171` E2E WCAG 2.1 AA, standalone, OWASP, k6 (`997` checks/`76` inv./`0` deadlocks), Lighthouse `98–100`/`100`, `0` vulns y `:4010` (`375`/`1440 px`).
