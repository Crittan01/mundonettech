# Plan Maestro Vivo — MundoNetTech (`mundonettech.co`)

> **Workboard Nivel 0 (≤ 160 lín.).** Estados: `[ ]` pendiente · `[R]` en auditoría · `[x]` certificado. Expande solo la fase activa; compacta cerradas a 1 línea `✅`. Arquitectura en [`ARCHITECTURE.md`](ARCHITECTURE.md).

## 1. Mapa Ejecutivo de Hitos y Fases

| Hito | Fase | Alcance resumido | Estado |
| --- | --- | --- | :---: |
| **Hito 1 — Go-Live** | **Fases 0–4A (`F0.1`–`F4A.3`)** | Fundación/RLS/MFA `aal2`/Bóveda, Catálogo/R2/360°/3D/WAC, CMS/Legal/SEO, Checkout/IVA/Pagos/Envíos/DIAN, Operación/`3.500 UVT`/RMA/PQR/Gates. | `[x]` |
| **Hito 2 — Escala** | **Fases 4B–6 (`F4B.1`–`F6.4`)** | CRM 360 + B2B + Copiloto 0-PII, Lealtad + Lifecycle + Salud/Backups GPG/DR + Ayuda v2, Mercado Libre `MCO` + Meta Catalog/CAPI. | `[x]` |
| **Compuerta Código** | **Auditoría Integral (`A1`–`A10`)** | 3 cortes estructurales + 5 espejos `Admin ↔ Cliente` + UX/Ops, multi-agente 0-supuestos. | `[x]` |
| **Compuerta Producto** | **Madurez Productiva (`P1`–`P7`)** | P0 Auth + Chrome/Cookies (`P1`), Footer/Reseñas/Banners (`P2`), Catálogo/PDP (`P3`), Checkout/Cuenta/B2B (`P4`), UI `/admin` (`P5`), Cableado vivo + Ayuda (`P6`), Certificación (`P7`). | `[x]` |
| **Compuerta Calle** | **Despliegue y Canales (`M1`–`M4`)** | `M1` Rodaje `:4010` ✅ · `M2` Legal + `STG` · `M3` Go-Live `mundonettech.co` · `M4` Meta/ML `MCO`. | `[/]` |
| **Hito 3 (Diferido)** | **Fase 7 — WhatsApp + Agente IA** | **Congelada hasta cerrar `M2`–`M4`:** Cloud API + Gemini TS + Inbox `/admin/whatsapp`. | `[ ]` |

---

## 2. Fase Activa — Compuerta Calle (`M2`–`M4`)

> Compuerta Producto `P1`–`P7` certificada al 100 % en [`PRODUCTION_CONTRACT.md`](PRODUCTION_CONTRACT.md). Detalles operativos en [`COMPLIANCE.md`](COMPLIANCE.md) y [`OPERATIONS.md`](OPERATIONS.md).

- `[x]` ✅ **Fases 0–6 (`F0.1`–`F6.4`, `ADR-001`..`045`):** núcleo retail/mayorista completo en PG 17 + Next 16 (`29` Cliente, `43` Admin, `24` APIs, `133` tablas).
- `[x]` ✅ **Auditoría Integral (`A1`–`A10`, `ADR-046`..`055`):** `guard:ast` + `guard:security-surface`, CSRF/SSRF/uploads, manifiesto PG17, espejos `Admin ↔ Cliente`, WCAG AA/tuteo, backup GPG/DR, CI SHA-pinned y rulesets.
- `[x]` ✅ **`M1` + Rediseño Base (`ADR-056`..`058`):** rodaje `:4010`, identidad «Titanium & Electric Sky», WOFF2 locales, Home, Auth animado y 5 vistas `/admin` con gráficas SVG + sidebar oscuro + `Cmd+K` RBAC.
- `[x]` ✅ **Compuerta Producto (`P1`–`P7`, `ADR-059`..`065`, PRs `#57`, `#59`–`#64`):** Auth P0/Chrome/Cookies, Footer/Newsletter/WhatsApp/`Review.featured`/banners, PLP/PDP/Favoritos/«Avísame»/`/comparar`, Carrito/Checkout/Cuenta/`/rastrear`/B2B, `components/admin/ui/` + `AdminMfaReauth` en 42 rutas `/admin`, cableado vivo `StoreSettings` + `updateTag` + tokens + Live Edit `aal2` + `/admin/ayuda` y certificación integral `P7` (`112` E2E WCAG AA, OWASP, `1.067` checks `k6`, Lighthouse `98–100`, `0` vuln. y rodaje `:4010`).
- `[ ]` **`M2` — Legal + `STG`:** completar datos legales reales (`docs/COMPLIANCE.md`), provisionar Supabase STG + R2 STG + Preview aislado en `develop`, validar `release:verify`, `backup:create` y `dr:drill` en `STG`.
- `[ ]` **`M3` — Go-Live `mundonettech.co`:** secretos aislados PRD, DNS/TLS, verificación humana `develop → production` + `release:verify` *fail-closed* y smoke test productivo.
- `[ ]` **`M4` — Canales en Producción:** activar credenciales productivas Meta Catalog/CAPI y Mercado Libre `MCO`, liberando `Fase 7`.

---

## 3. Handoff

- **Siguiente:** **Implementador `M2` (Legal + `STG`)** desde `develop` limpio (`docs/COMPLIANCE.md` y `docs/OPERATIONS.md`).
- **Leer:** `AGENTS.md`, `docs/STATE.md`, `docs/PLAN.md`, `docs/COMPLIANCE.md`, `docs/OPERATIONS.md` y `docs/SECURITY.md`.
- **Certificado `[x]` (`P7`, PR `#64`):** `758` AST, `176` Server Actions, `231` Route Handlers, `52` mig., `135` tablas, `2.343` RLS, `1.476` pruebas, `112` E2E WCAG AA, OWASP endurecido, `1.067` checks `k6` (`0` deadlocks), Lighthouse `98–100` móvil/`100` escritorio, `0` vuln. y rodaje `:4010`.
