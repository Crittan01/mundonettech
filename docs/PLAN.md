# Plan Maestro Vivo — MundoNetTech (`mundonettech.co`)

> **Workboard Nivel 0 (≤ 160 lín.).** Estados: `[ ]` pendiente · `[R]` en auditoría · `[x]` certificado. Expande solo la fase activa; compacta cerradas a 1 línea `✅`. Arquitectura en [`ARCHITECTURE.md`](ARCHITECTURE.md).

## 1. Mapa Ejecutivo de Hitos y Fases

| Hito | Fase | Alcance resumido | Estado |
| --- | --- | --- | :---: |
| **Hito 1 — Go-Live** | **Fases 0–4A (`F0.1`–`F4A.3`)** | Fundación/RLS/MFA `aal2`/Bóveda, Catálogo/R2/360°/3D/WAC, CMS/Legal/SEO, Checkout/IVA/Pagos/Envíos/DIAN, Operación/`3.500 UVT`/RMA/PQR/Gates. | `[x]` |
| **Hito 2 — Escala** | **Fases 4B–6 (`F4B.1`–`F6.4`)** | CRM 360 + B2B + Copiloto 0-PII, Lealtad + Lifecycle + Salud/Backups GPG/DR + Ayuda v2, Mercado Libre `MCO` + Meta Catalog/CAPI. | `[x]` |
| **Compuerta Código** | **Auditoría Integral (`A1`–`A10`)** | 3 cortes estructurales + 5 espejos `Admin ↔ Cliente` + UX/Ops, multi-agente 0-supuestos. | `[x]` |
| **Compuerta Producto** | **Madurez Productiva (`P1`–`P7`)** | P0 Auth + Chrome/Cookies (`P1`), Footer/Reseñas/Banners (`P2`), Catálogo/PDP (`P3`), Checkout/Cuenta/B2B (`P4`), UI `/admin` (`P5`), Cableado vivo + Ayuda (`P6`), Certificación (`P7`) + Legal CO (`#65`). | `[x]` |
| **Compuerta UX** | **Ergonomía y *Poka-Yoke* (`U1`–`U6`)** | Kit `components/forms/` + `/admin/configuracion` Tabs (`U1`), Comercial (`U2`), Logística/Pagos/Posventa (`U3`), CRM/B2B/CMS/Gobierno (`U4`), Capa Cliente 100 % (`U5`), Certificación (`U6`). | `[/]` |
| **Compuerta Calle** | **Despliegue y Canales (`M1`–`M4`)** | `M1` Rodaje `:4010` ✅ · tras `U6` + sandbox local: `M2` Legal + `STG` · `M3` Go-Live `mundonettech.co` · `M4` Meta/ML `MCO`. | `[ ]` |
| **Hito 3 (Diferido)** | **Fase 7 — WhatsApp + Agente IA** | **Congelada hasta cerrar `U1`–`U6` y `M2`–`M4`:** Cloud API + Gemini TS + Inbox `/admin/whatsapp`. | `[ ]` |

---

## 2. Fase Activa — Compuerta UX & *Poka-Yoke* (`U1`–`U6`)

> Contrato completo de controles, módulos, criterios y apertura/cierre en [`UX_POKA_YOKE_CONTRACT.md`](UX_POKA_YOKE_CONTRACT.md).

- `[x]` ✅ **Fases 0–6 + Auditoría `A1`–`A10` + `M1`–`V3` (`ADR-001`..`058`):** plataforma base retail/mayorista PG 17 + Next 16, RLS, CI SHA-pinned e identidad «Titanium & Electric Sky».
- `[x]` ✅ **Compuerta Producto (`P1`–`P7`, PRs `#57`–`#64`) + Cierre Legal CO (`#65`):** Storefront + 45 rutas `/admin` + cableado vivo + identidad legal en BD sin PII en Git (`112` E2E WCAG AA, OWASP, `k6`, Lighthouse `98–100`).
- `[R]` **`U1` (`feat/u1-smart-forms-and-settings`):** kit `components/forms/` (16 controles: `$ COP`, `% bps`, `HH:MM`, NIT DV DIAN, `+57`, DANE combobox, `BusinessHoursBuilder`, redes, correo, OTP) + `/admin/configuracion` en 4 Tabs sin centavos ni jerga «Flex».
- `[ ]` **`U2` (`feat/u2-admin-commercial-ux`):** Admin Comercial (`/catalogo/*` con `$ COP` + margen en vivo + GS1, `/precios/*` con `$ COP`/`%` condicional, `/inventario` y `/canales` con `%` comisión).
- `[ ]` **`U3` (`feat/u3-admin-ops-logistics-ux`):** Admin Operación (`/logistica` en Tabs + zonas Bogotá con `$ COP`, `HH:MM` y `DaneCombobox` chips, `/pagos` COD/créditos `$ COP`, `/pedidos/[id]`, `/facturacion`, `/posventa` Tabs y `/resenas`).
- `[ ]` **`U4` (`feat/u4-admin-crm-b2b-cms-ux`):** Admin CRM/B2B/Venta asistida (NIT DIAN, `+57`, DANE, `$ COP`), CMS/redirecciones/comunicaciones (asistente de tokens y vista previa), Crecimiento y Gobierno con Tabs y validación inline.
- `[ ]` **`U5` (`feat/u5-client-forms-ux`):** Capa Cliente 100 % (Checkout con `DaneCombobox` + documento/DV DIAN + validación inline paso a paso, Mi Cuenta, B2B `/empresas`/`/propuesta`, `/rastrear` máscara + OTP 6 casillas, Auth fuerza contraseña, filtros `$ COP` PLP, Reseñas/Newsletter/PQR).
- `[ ]` **`U6` (`chore/u6-ux-poka-yoke-certification`):** guarda anti-«centavos»/«bps» en UI, E2E de controles inteligentes, 8 suites completas (`Lighthouse ≥ 95`) y rodaje visual `:4010` liberando sandbox + `M2`–`M4`.
- `[ ]` **Siguiente — Sandbox local + Compuerta Calle (`M2`–`M4`):** pruebas reales Cloudflare/Resend/Wompi/Aveonline/MeLi en `LOCAL` → `M2` `STG` → `M3` Go-Live `mundonettech.co` → `M4` Canales PRD → `Fase 7`.

---

## 3. Handoff

- **Siguiente:** **Auditor `U1`** (rama `feat/u1-smart-forms-and-settings`, estado `[R]`): auditar el 100 % del kit y `/admin/configuracion` contra `ADR-066`; evidencia del implementador: `782` AST, `1.951` pruebas, `116` E2E WCAG AA, OWASP, `917` checks k6 (`76` invariantes/`0` deadlocks), Lighthouse `97–100` móvil/`100` escritorio, `0` vuln. y rodaje `:4010` (`375`/`1440 px`). Certificar según §6.3, abrir PR y fusionar; luego pasar a `U2`.
- **Leer:** `AGENTS.md`, `docs/STATE.md`, `docs/PLAN.md`, `docs/UX_POKA_YOKE_CONTRACT.md`, `docs/ARCHITECTURE.md` y `docs/SECURITY.md`.
- **Certificado `[x]` (`P7` `#64` + Legal CO `#65`):** `758` AST, `52` mig., `135` tablas, `2.343` RLS, `1.476+` pruebas, `112` E2E WCAG AA, OWASP, `k6`, Lighthouse `98–100` y `0` vuln.
