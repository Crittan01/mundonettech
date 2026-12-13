# Estado Actual del Proyecto — MundoNetTech (`mundonettech.co`)

> **Documento vivo Nivel 0 (≤ 120 lín., cero bitácoras).** Mapa en [`INDEX.md`](INDEX.md).

## Fotografía ejecutiva

- **Estado:** Fases 0–6, `A1`–`A10`, `M1`–`V3`, `P1`–`P7`, `U1`–`U6`, UX/UI 10/10, Cortes 1–5 ✅ · auditoría de seguridad `MNT-SEC-001`..`012` y `MNT-QA-001` `[x]` certificada por Kimi sobre `8e431d8`, sin regresiones · `Fase 7` congelada.
- **Operación:** `mundonettech.co` · `MNT-YYYY-NNNN` · Retail/mayorista tech CO · **`NO_RESPONSABLE_IVA`** (`3.500 UVT`, `ADR-009`).
- **Inventario real:** `1.084` fuentes AST (`498` UI *Poka-Yoke*), `31` págs. Cliente, `39` módulos planos `/admin/<recurso>` (`63` págs. protegidas), `34` rutas API (`238` handlers, `196` Server Actions), `137` tablas PG 17 (`66` mig., `2.377` RLS/Data API) y `ADR-001`..`082`.
- **Seguridad:** `MNT-SEC-001`..`012` y `MNT-QA-001` `[x]` certificados sobre `8e431d8`; evidencia A/B final para parser Aveonline y aislamiento Meta, sin regresiones en los demás IDs. Los bloqueos de infraestructura externa STG/PRD de [`SECURITY_AUDIT.md` §6](SECURITY_AUDIT.md#6-bloqueos-de-infraestructura-antes-de-stgprd) siguen pendientes; el despliegue STG/PRD no está certificado.

## Topología de ambientes

| Ambiente | URL / Puertos | Estado |
| --- | --- | --- |
| **LOCAL** | Next `:4010` (`:4110` E2E) · API `:54421` · PG 17 `:54422` (`:54428` tests) · Studio `:54423` · Mailpit `:54424` | Operativo (`P1`–`P7` + `U1`–`U6` + `#79`–`#85` ✅, «Titanium & Electric Sky») · listo para Sandbox + `M2` |
| **STG** | `develop` → Preview + Supabase STG aislado (`protect-develop` activo) | Pendiente de Sandbox local + `M2` y de las evidencias externas de [`SECURITY_AUDIT.md` §6](SECURITY_AUDIT.md#6-bloqueos-de-infraestructura-antes-de-stgprd); despliegue no certificado |
| **PRD** | `production` → `mundonettech.co` + Supabase PRD + R2 (`protect-production` activo) | *Fail-closed* (`release:verify`) hasta `M3`; evidencias externas de §6 pendientes y despliegue no certificado |

## Capacidades construidas

- **Fases 0–3 ✅:** Next 16/PG 17/RLS/MFA/bóveda, catálogo/media R2/WAC, CMS/legal/SEO, carrito/checkout `BigInt` + Outbox 0-PII, pagos, Aveonline/Bogotá propio, Resend/Svix y DIAN.
- **Fases 4A–4B ✅:** operación/finanzas, `3.500 UVT`, cuenta/invitados OTP, RMA/seriales, PQR/reseñas, gates OWASP/E2E+axe/Lighthouse/k6, CRM 360, B2B y Copiloto 0-PII.
- **Fases 5–6 ✅:** puntos/referidos, segmentos/journeys/RFM-LTV, salud, backups GPG R2, DR, Ayuda y capacitación por rol (8 roles × 39 módulos × 10 flujos E2E), Mercado Libre `MCO` y Meta Catalog/CAPI.

## Secuencia hacia Producción (`A1`–`A10` → `M1` → `P1`–`P7` → `U1`–`U6` → `#79`–`#85` ✅ → `M2`–`M4` → `Fase 7`)

1. **`A1`–`A10` · `M1`–`V3` · `P1`–`P7` + Legal CO (`#65`) · `U1`–`U6` (`#70`–`#77`) ✅:** 16 controles `components/forms/`, 100 % *Poka-Yoke*, identidad legal en BD sin PII en Git, OWASP, `k6` y Lighthouse `98–100`.
2. **Rediseño 10/10 `/admin` + Capa Cliente (`#79`–`#85`, `ADR-072`–`073`) ✅:** `/admin` Obsidian Floating Studio (`#84`: sidebar colapsable 39 íconos, `⌘K`, `AdminSlideOver`, gráficas SVG + UVT radial, Bento) y Capa Cliente *KVIST + SOLUM* (`#85`: header *glass pill*, Home Bento 12 col, `ProductCard` galería, PLP/PDP *Spec-Bento*, Checkout Obsidian, Mi Cuenta/B2B/Ayuda/CMS).
3. **Siguiente — Sandbox local + `M2`–`M4`:** pruebas reales R2/Resend/Wompi/Aveonline/MeLi en `LOCAL` → `STG` (`M2`), Go-Live `mundonettech.co` (`M3`) y Canales PRD (`M4`), habilitando `Fase 7`.
