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
- `[x]` ✅ **`U1` (`#70`, `ADR-066`):** kit `components/forms/` (16 controles *Poka-Yoke*) + `/admin/configuracion` en 4 Tabs sin «centavos»/«bps»/«Flex».
- `[x]` ✅ **`U2` (`#72`, `ADR-067`):** Admin Comercial 100 % (`/catalogo/*` 6 Tabs + margen en vivo + GS1 + `cm`/`mm`, `/precios/*` `$ COP`/`%` condicional + vigencias, `/inventario` y `/canales` con `%` + ajuste `$ COP`).
- `[x]` ✅ **`U3` (`#73`, `ADR-068`):** Admin Operación 100 % (`/logistica` Tabs + zonas `$ COP`/`HH:MM`/`DaneCombobox` + bultos/despacho, `/pagos` COD/crédito exacto, `/pedidos`, `/facturacion`, `/posventa` Tabs y `/resenas`).
- `[x]` ✅ **`U4` (`#74`, `ADR-069`):** Admin CRM/B2B/Venta asistida, CMS/Redirecciones/Comunicaciones, Crecimiento/RFM y Gobierno 100 % (Tabs, asistentes de tokens/bloques, DV DIAN, bóveda con guías, `AdminConfirmDialog` y CSP Zod `jitless`).
- `[x]` ✅ **`U5` (`#76`, `ADR-070`, migración `53`):** Capa Cliente 100 % (Checkout DANE + documento/DV DIAN, Mi Cuenta con documento persistente, B2B `/empresas`/`/propuesta`, `/rastrear` + OTP 6 casillas, Auth ASCII, filtros `$ COP`, Reseñas/Newsletter/PQR).
- `[R]` **`U6` (`chore/u6-ux-poka-yoke-certification`, `ADR-071`):** guarda AST sobre 315 fuentes UI, defensas numéricas completas, 4 E2E integrales, 2.559 pruebas, 171 E2E WCAG AA y rodaje `:4010`; pendiente de Auditor para liberar sandbox + `M2`–`M4`.
- `[ ]` **Siguiente — Sandbox local + Compuerta Calle (`M2`–`M4`):** pruebas reales Cloudflare/Resend/Wompi/Aveonline/MeLi en `LOCAL` → `M2` `STG` → `M3` Go-Live `mundonettech.co` → `M4` Canales PRD → `Fase 7`.

---

## 3. Handoff

- **Siguiente:** **Auditor `U6`** (rama `chore/u6-ux-poka-yoke-certification` ya `[R]`): auditar el 100 % de archivos y exactitud entera/seguridad, reejecutar §5 + `:4010` (`375`/`1440 px`); si certifica, subir, abrir PR contra `develop` y fusionar con CI verde. El Implementador no abrió PR ni tocó `develop`; `M2` sigue bloqueado hasta `[x]`.
- **Leer:** `AGENTS.md`, `docs/STATE.md`, `docs/PLAN.md`, `docs/UX_POKA_YOKE_CONTRACT.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md` y `docs/DECISIONS.md`.
- **Certificado (`U5`, `#76`, `ADR-070`):** `845` AST, `2.493` pruebas, `167` E2E WCAG 2.1 AA, `53` mig./`601` CHECK, standalone, OWASP, k6 (`991` checks/`76` inv./`0` deadlocks), Lighthouse `99–100`/`100`, `0` vulns y `:4010` (`375`/`1440 px`).
