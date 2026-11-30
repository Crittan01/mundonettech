# Estado Actual del Proyecto — MundoNetTech (`mundonettech.co`)

> **Documento vivo de Nivel 0 (≤ 120 lín., cero bitácoras).** Mapa en [`INDEX.md`](INDEX.md).

## Fotografía ejecutiva

- **Estado:** **Fases 0–6 ✅ · Auditoría `A1`–`A10` ✅ · `M1`–`V3` ✅ · Compuerta Producto `P1`–`P7` ✅ · activa Compuerta Calle `M2`–`M4` · `Fase 7` congelada**.
- **Operación:** `mundonettech.co` · `MNT-YYYY-NNNN` · Retail/mayorista tech CO · **`NO_RESPONSABLE_IVA`** (`3.500 UVT`, `ADR-009`).
- **Inventario real:** `758` fuentes AST (`148` módulos `packages/*`), `31` págs. Cliente, `45` `/admin`, `33` APIs, `135` tablas PG 17 (`52` mig., `637` índices, `2.343` RLS) y `1.476` pruebas + `112` E2E (`ADR-001`..`065`).

## Topología de ambientes

| Ambiente | URL / Puertos | Estado |
| --- | --- | --- |
| **LOCAL** | Next `:4010` (`:4110` E2E) · API `:54421` · PG 17 `:54422` (`:54428` tests) · Studio `:54423` · Mailpit `:54424` | Operativo (`M1`–`V3` + `P1`–`P7` ✅, «Titanium & Electric Sky») · listo para `M2` |
| **STG** | `develop` → Preview + Supabase STG aislado (ruleset `protect-develop` activo) | Habilitado tras certificar `P7` ✅ · siguiente paso: `M2` Legal + `STG` |
| **PRD** | `production` → `mundonettech.co` + Supabase PRD + R2 (ruleset `protect-production` activo) | *Fail-closed* (`release:verify`) hasta `M3` |

## Capacidades construidas

- **Fases 0–3 ✅:** Next 16/PG 17/RLS/MFA/bóveda, catálogo/media R2/WAC, CMS/legal/SEO, carrito/checkout `BigInt` + Outbox 0-PII, pagos, Aveonline/Flex, Resend/Svix y DIAN.
- **Fases 4A–4B ✅:** operación/finanzas, `3.500 UVT`, cuenta/invitados OTP, RMA/seriales, PQR/reseñas, gates OWASP/E2E+axe/Lighthouse/k6, CRM 360, B2B y Copiloto 0-PII.
- **Fases 5–6 ✅:** puntos/referidos, segmentos/journeys/RFM-LTV, salud, backups GPG R2, DR, Ayuda v2, Mercado Libre `MCO` y Meta Catalog/CAPI.

## Secuencia hacia Producción (`A1`–`A10` ✅ → `M1` ✅ → `P1`–`P7` ✅ → `M2`–`M4` → `Fase 7`)

1. **`A1`–`A10` Auditoría Integral ✅:** cerrada con las 8 suites en verde, CI paralelo SHA-40 y rulesets activos en `develop`/`production`.
2. **`M1` + Rediseño Base (`ADR-056`..`058`) ✅:** rodaje `:4010`, identidad «Titanium & Electric Sky», fuentes WOFF2, Home, Auth animado y 5 vistas `/admin` con gráficas SVG (`Lighthouse 99–100`).
3. **`P1`–`P7` Compuerta Producto ✅ (`ADR-059`..`065`, PRs `#57`–`#64`):** Auth P0/Chrome/Cookies, Footer/Newsletter/WhatsApp/reseñas, PLP/PDP/Favoritos/comparador, Carrito/Checkout/Cuenta/`/rastrear`/B2B, UI `/admin` + `AdminMfaReauth`, cableado vivo `StoreSettings` + `updateTag` + Live Edit `aal2` + `/admin/ayuda` y certificación integral `P7` (`112` E2E WCAG AA, OWASP, `1.067` checks `k6`, Lighthouse `98–100` móvil/`100` escritorio, `0` vuln. y rodaje `:4010`).
4. **`M2`–`M4` Calle (activa):** Legal + `STG` (`M2`), Go-Live `mundonettech.co` (`M3`) y Meta/ML `MCO` (`M4`), habilitando `Fase 7`.
