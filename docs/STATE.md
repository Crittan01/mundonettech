# Estado Actual del Proyecto — MundoNetTech (`mundonettech.co`)

> **Documento vivo Nivel 0 (≤ 120 lín., cero bitácoras).** Mapa en [`INDEX.md`](INDEX.md).

## Fotografía ejecutiva

- **Estado:** **Fases 0–6 · `A1`–`A10` · `M1`–`V3` · `P1`–`P7` + Legal CO (`#65`) · `U1`–`U6` (`#70`–`#77`) · Admin/Ayuda/UX-UI (`#79`–`#83`) + `/admin` Obsidian Floating Studio (`ADR-072`) ✅ · siguiente: Bloque 3 Capa Cliente 10/10 + Sandbox local/`M2`–`M4` · `Fase 7` congelada**.
- **Operación:** `mundonettech.co` · `MNT-YYYY-NNNN` · Retail/mayorista tech CO · **`NO_RESPONSABLE_IVA`** (`3.500 UVT`, `ADR-009`).
- **Inventario real:** `955` fuentes AST (`415` UI *Poka-Yoke*), `31` págs. Cliente, `39` módulos planos `/admin/<recurso>` (`63` págs. protegidas), `33` APIs, `137` tablas PG 17 (`54` mig., `2.377` RLS/Data API) y `172` rutas build (`ADR-001`..`071`).

## Topología de ambientes

| Ambiente | URL / Puertos | Estado |
| --- | --- | --- |
| **LOCAL** | Next `:4010` (`:4110` E2E) · API `:54421` · PG 17 `:54422` (`:54428` tests) · Studio `:54423` · Mailpit `:54424` | Operativo (`P1`–`P7` + `U1`–`U6` + `#79`–`#83` ✅, «Titanium & Electric Sky») · listo para Sandbox + `M2` |
| **STG** | `develop` → Preview + Supabase STG aislado (`protect-develop` activo) | Habilitado tras certificación integral ✅ · siguiente: Sandbox local + `M2` Legal/`STG` |
| **PRD** | `production` → `mundonettech.co` + Supabase PRD + R2 (`protect-production` activo) | *Fail-closed* (`release:verify`) hasta `M3` |

## Capacidades construidas

- **Fases 0–3 ✅:** Next 16/PG 17/RLS/MFA/bóveda, catálogo/media R2/WAC, CMS/legal/SEO, carrito/checkout `BigInt` + Outbox 0-PII, pagos, Aveonline/Bogotá propio, Resend/Svix y DIAN.
- **Fases 4A–4B ✅:** operación/finanzas, `3.500 UVT`, cuenta/invitados OTP, RMA/seriales, PQR/reseñas, gates OWASP/E2E+axe/Lighthouse/k6, CRM 360, B2B y Copiloto 0-PII.
- **Fases 5–6 ✅:** puntos/referidos, segmentos/journeys/RFM-LTV, salud, backups GPG R2, DR, Ayuda y capacitación por rol (8 roles × 39 módulos × 10 flujos E2E), Mercado Libre `MCO` y Meta Catalog/CAPI.

## Secuencia hacia Producción (`A1`–`A10` → `M1` → `P1`–`P7` → `U1`–`U6` → `#79`–`#83` ✅ → `M2`–`M4` → `Fase 7`)

1. **`A1`–`A10` · `M1`–`V3` · `P1`–`P7` + Legal CO (`#65`) · `U1`–`U6` (`#70`–`#77`) ✅:** 16 controles `components/forms/`, 100 % *Poka-Yoke*, identidad legal en BD sin PII en Git, OWASP, `k6` y Lighthouse `98–100`.
2. **Admin, Rutas Planas, Ayuda por Rol y Obsidian Floating Studio (`#79`–`#83` + `ADR-072`) ✅:** marco Obsidian continuo + lienzo flotante `26px`, sidebar colapsable vivo (`256 ↔ 76px`, 39 íconos, acordeones `grid-template-rows`, `⌘K` Obsidian), primitivas `admin/ui/*` + `AdminSlideOver`, gráficas SVG animadas + medidor radial 3.500 UVT y Bento en `/admin`, `/hoy`, `/pedidos` y `/catalogo`.
3. **Siguiente — Bloque 3 Capa Cliente 10/10 + Sandbox local/`M2`–`M4`:** rediseño 10/10 del storefront (`KVIST + SOLUM`), pruebas reales R2/Resend/Wompi/Aveonline/MeLi en `LOCAL` → `STG` (`M2`), Go-Live `mundonettech.co` (`M3`) y Canales PRD (`M4`), habilitando `Fase 7`.
