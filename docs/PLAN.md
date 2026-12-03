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
| **Compuerta Admin** | **Normalización, Ayuda y UX/UI (`#79`–`#83`)** | Bloque A (`#79`), 39 rutas planas (`#80`), Capacitación por rol (`#81`), Rediseño UX/UI `/admin` (`#82`), Certificación integral (`#83`). | `[x]` |
| **Compuerta Calle** | **Despliegue y Canales (`M1`–`M4`)** | `M1` Rodaje `:4010` ✅ · Sandbox local + `M2` Legal/`STG` · `M3` Go-Live `mundonettech.co` · `M4` Meta/ML `MCO`. | `[ ]` |
| **Hito 3 (Diferido)** | **Fase 7 — WhatsApp + Agente IA** | **Congelada hasta cerrar `M2`–`M4`:** Cloud API + Gemini TS + Inbox `/admin/whatsapp`. | `[ ]` |

---

## 2. Fase Activa — Sandbox Local y Compuerta Calle (`M2`–`M4`)

> Playbook de integraciones en [`INTEGRATIONS.md`](INTEGRATIONS.md); checklist de ambientes y release en [`OPERATIONS.md`](OPERATIONS.md) y [`COMPLIANCE.md`](COMPLIANCE.md).

- `[x]` ✅ **Fases 0–6 + `A1`–`A10` + `M1`–`V3` (`ADR-001`..`058`):** base retail/mayorista PG 17 + Next 16, RLS, CI SHA-pinned e identidad «Titanium & Electric Sky».
- `[x]` ✅ **Compuerta Producto (`P1`–`P7`, `#57`–`#64`) + Legal CO (`#65`):** Storefront + `/admin` + cableado vivo + identidad legal en BD sin PII en Git (`112` E2E WCAG AA, OWASP, `k6`, Lighthouse `98–100`).
- `[x]` ✅ **Compuerta UX (`U1`–`U6`, `#70`–`#77`, `ADR-066`..`071`):** 16 controles `components/forms/`, 100 % Admin/Cliente *Poka-Yoke*, migración `53` y guarda AST `guard:ux-poka-yoke`.
- `[x]` ✅ **Admin, Rutas Planas, Capacitación y Obsidian Floating Studio (`#79`–`#83` + `ADR-072`):** shell Obsidian continuo + lienzo flotante `26px`, sidebar colapsable (`256 ↔ 76px`, 39 íconos, acordeones suaves, `⌘K` Obsidian), `AdminSlideOver`, gráficas SVG animadas + medidor semicircular 3.500 UVT y Bento en `/admin`, `/hoy`, `/pedidos` y `/catalogo`.
- `[ ]` **Bloque 3 — Capa Cliente 10/10:** rediseño editorial storefront sobre la base de tokens y animaciones 60 fps (`ADR-072`).
- `[ ]` **Sandbox local (`LOCAL` `:4010`):** pruebas reales R2/Turnstile, Resend/Svix, Wompi, Aveonline y Mercado Libre `MCO` sandbox vía bóveda `/admin/integraciones`.
- `[ ]` **`M2` — Legal definitivo y ambiente `STG`:** identidad empresarial real en BD, despliegue `STG` aislado (`develop`) y `release:verify`.
- `[ ]` **`M3`–`M4` — Go-Live `mundonettech.co` y Canales PRD:** promoción humana `develop → production`, Meta/Mercado Libre PRD y habilitación de `Fase 7`.

---

## 3. Handoff

- **Siguiente:** **Bloque 3 — Capa Cliente 10/10** (y luego Sandbox local + `M2` `STG`) partiendo de `develop` limpio (`git checkout develop && git pull --ff-only origin develop`).
- **Leer:** `AGENTS.md`, `docs/STATE.md`, `docs/PLAN.md`, `docs/INTEGRATIONS.md`, `docs/OPERATIONS.md`, `docs/COMPLIANCE.md` y `docs/SECURITY.md`.
- **Certificado (`#83`):** `955` AST, `415` UI *Poka-Yoke*, `137` tablas PG 17 (`54` mig.), `2.377` RLS/Data API, `172` rutas build, unit + PG 17 + E2E WCAG 2.1 AA (`375`/`1440 px`), OWASP, `k6` y Lighthouse `98–100`.
