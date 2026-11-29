# Plan Maestro Vivo — MundoNetTech (`mundonettech.co`)

> **Workboard Nivel 0 (≤ 160 lín.).** Estados: `[ ]` pendiente · `[R]` en auditoría · `[x]` certificado. Expande solo la fase activa; compacta cerradas a 1 línea `✅`. Arquitectura en [`ARCHITECTURE.md`](ARCHITECTURE.md).

## 1. Mapa Ejecutivo de Hitos y Fases

| Hito | Fase | Alcance resumido | Estado |
| --- | --- | --- | :---: |
| **Hito 1 — Go-Live** | **Fases 0–4A (`F0.1`–`F4A.3`)** | Fundación/RLS/MFA `aal2`/Bóveda, Catálogo/R2/360°/3D/WAC, CMS/Legal/SEO, Checkout/IVA/Pagos/Envíos/DIAN, Operación/`3.500 UVT`/RMA/PQR/Gates. | `[x]` |
| **Hito 2 — Escala** | **Fases 4B–6 (`F4B.1`–`F6.4`)** | CRM 360 + B2B + Copiloto 0-PII, Lealtad + Lifecycle + Salud/Backups GPG/DR + Ayuda v2, Mercado Libre `MCO` + Meta Catalog/CAPI. | `[x]` |
| **Compuerta Código** | **Auditoría Integral (`A1`–`A10`)** | 3 cortes estructurales + 5 espejos `Admin ↔ Cliente` + UX/Ops, multi-agente 0-supuestos. | `[x]` |
| **Compuerta Producto** | **Madurez Productiva (`P1`–`P7`)** | P0 Auth + Chrome/Cookies (`P1`), Footer/Reseñas/Banners (`P2`), Catálogo/PDP (`P3`), Checkout/Cuenta/B2B (`P4`), UI `/admin` (`P5`), Cableado vivo + Ayuda (`P6`), Certificación (`P7`). | `[/]` |
| **Compuerta Calle** | **Despliegue y Canales (`M1`–`M4`)** | `M1` Rodaje `:4010` ✅ · tras `P7`: `M2` Legal + `STG` · `M3` Go-Live `mundonettech.co` · `M4` Meta/ML `MCO`. | `[ ]` |
| **Hito 3 (Diferido)** | **Fase 7 — WhatsApp + Agente IA** | **Congelada hasta cerrar `P1`–`P7` y `M2`–`M4`:** Cloud API + Gemini TS + Inbox `/admin/whatsapp`. | `[ ]` |

---

## 2. Fase Activa — Compuerta Producto (`P1`–`P7`)

> Contrato completo de decisiones, compuertas y apertura/cierre en [`PRODUCTION_CONTRACT.md`](PRODUCTION_CONTRACT.md).

- `[x]` ✅ **Fases 0–6 (`F0.1`–`F6.4`, `ADR-001`..`045`):** núcleo retail/mayorista completo en PG 17 + Next 16 (`29` Cliente, `43` Admin, `24` APIs, `133` tablas).
- `[x]` ✅ **Auditoría Integral (`A1`–`A10`, `ADR-046`..`055`):** `guard:ast` + `guard:security-surface`, CSRF/SSRF/uploads, manifiesto PG17 (`133` tablas/`48` mig./`629` índices/`2.309` RLS), espejos `Admin ↔ Cliente`, WCAG AA/tuteo, backup GPG/DR, CI SHA-pinned y rulesets.
- `[x]` ✅ **`M1` + Rediseño Base (`ADR-056`..`058`):** rodaje `:4010`, identidad «Titanium & Electric Sky», WOFF2 locales, Home, Auth animado y 5 vistas `/admin` con gráficas SVG + sidebar oscuro + `Cmd+K` RBAC.
- `[x]` ✅ **`P1` (`ADR-059`, PR `#57`):** Auth Admin P0 (`<Suspense>`, `POST`, paridad Turnstile `LOCAL`), `guard:boundaries` anti-contaminación (código/docs/tests), anchos productivos + Checkout enfocado, anuncios + Mega-menú + `Cmd+K` + `/rastrear` y Cookies Ley 1581 con auditoría PG autoritativa.
- `[ ]` **`P2` (`feat/p2-footer-reviews-banners`):** Footer 4 columnas, Newsletter (`Contact`+`Consent`), medios de pago sincronizados, WhatsApp contextual + flotante en catálogo/PDP, `Review.featured` en Home/`ProductCard` y banners promo post-cookies.
- `[ ]` **`P3` (`feat/p3-catalog-pdp-compare`):** PLP 2 columnas + `Sheet` + facetas, PDP (lightbox + `360°`/`3D`, variantes, Favoritos, «Avísame cuando vuelva», reseñas + JSON-LD) y `/comparar`.
- `[ ]` **`P4` (`feat/p4-checkout-account-b2b`):** Carrito 2+1, Checkout enfocado (stepper, DANE, COD, retracto Ley 1480), Mi Cuenta (pestañas/Favoritos/reorden), `/rastrear` OTP, Ayuda/Legal `.cms-markdown` y B2B.
- `[ ]` **`P5` (`feat/p5-admin-design-system`):** `components/admin/ui/` + `AdminMfaReauth` en 100 % de las 30+ rutas `/admin` y vistas de detalle (`/catalogo/[id]`, `/pedidos/[id]`, `/crm/[contactId]`, `/b2b/[id]`).
- `[ ]` **`P6` (`feat/p6-live-wiring-admin-help`):** `StoreSettings` + `storefrontConfig` Zod + `updateTag`, tokens legales/CMS, edición in-place opt-in (`aal2`), `/admin/ayuda` + `?` + Novedades PG + contador RBAC.
- `[ ]` **`P7` (`chore/p7-production-certification`):** 8 suites completas, `Lighthouse ≥ 95` móvil/escritorio, `k6`, OWASP, `audit:dependencies` y rodaje visual `:4010` liberando `M2`–`M4`.
- `[ ]` **Siguiente — Compuerta Calle (`M2`–`M4`, tras `P7`):** `M2` Legal + `STG` → `M3` Go-Live `mundonettech.co` → `M4` Meta/ML `MCO` → `Fase 7`.

---

## 3. Handoff

- **Siguiente:** **Implementador `P2`** (crear rama `feat/p2-footer-reviews-banners` desde `develop` limpio): Footer modular 4 columnas, Newsletter (`Contact` + `Consent` + vista Admin), insignias de pago sincronizadas, WhatsApp contextual + flotante (catálogo/PDP), `Review.featured` en Home/`ProductCard` y banners promo CMS post-cookies según `PRODUCTION_CONTRACT.md` (§3.1, §4.1, §4.2, §6.1).
- **Leer:** `AGENTS.md`, `docs/STATE.md`, `docs/PLAN.md`, `docs/PRODUCTION_CONTRACT.md`, `docs/ARCHITECTURE.md` y `docs/DECISIONS.md`.
- **Certificado `[x]` (`P1`, PR `#57`):** `678` AST, `49` mig., `133` tablas, `2.309` RLS, `1.406` pruebas, `95` E2E, OWASP, k6 (`0` deadlocks/`76` inv.), Lighthouse `≥ 95` (8 auditorías), `0` vuln. high/critical y build `126/126`.
