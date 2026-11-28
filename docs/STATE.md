# Estado Actual del Proyecto — MundoNetTech (`mundonettech.co`)

> **Documento vivo de Nivel 0 (≤ 120 lín., cero bitácoras).** Mapa en [`INDEX.md`](INDEX.md).

## Fotografía ejecutiva

- **Estado:** **Fases 0–6 ✅ · Auditoría `A1`–`A10` ✅ · `M1`–`V3` (`ADR-056`..`058`) ✅ · Compuerta Producto `P1`–`P7` activa ([`PRODUCTION_CONTRACT.md`](PRODUCTION_CONTRACT.md)) · sigue `M2`–`M4` · `Fase 7` congelada**.
- **Operación:** `mundonettech.co` · `MNT-YYYY-NNNN` · Retail/mayorista tech CO · **`NO_RESPONSABLE_IVA`** (`3.500 UVT`, `ADR-009`).
- **Inventario real:** `648` fuentes AST (`142` módulos `packages/*`), `29` págs. Cliente, `43` `/admin`, `24` APIs, `133` tablas PG 17 (`48` mig., `629` índices, `2.309` RLS) y `1.390` pruebas + `92` E2E (`ADR-001`..`058`).

## Topología de ambientes

| Ambiente | URL / Puertos | Estado |
| --- | --- | --- |
| **LOCAL** | Next `:4010` (`:4110` E2E) · API `:54421` · PG 17 `:54422` (`:54428` tests) · Studio `:54423` · Mailpit `:54424` | Operativo (`M1`–`V3` ✅, «Titanium & Electric Sky») · en `P1`–`P7` |
| **STG** | `develop` → Preview + Supabase STG aislado (ruleset `protect-develop` activo) | Bloqueado hasta certificar `P7` → `M2` |
| **PRD** | `production` → `mundonettech.co` + Supabase PRD + R2 (ruleset `protect-production` activo) | *Fail-closed* (`release:verify`) hasta `M3` |

## Capacidades construidas

- **Fases 0–3 ✅:** Next 16/PG 17/RLS/MFA/bóveda, catálogo/media R2/WAC, CMS/legal/SEO, carrito/checkout `BigInt` + Outbox 0-PII, pagos, Aveonline/Flex, Resend/Svix y DIAN.
- **Fases 4A–4B ✅:** operación/finanzas, `3.500 UVT`, cuenta/invitados OTP, RMA/seriales, PQR/reseñas, gates OWASP/E2E+axe/Lighthouse/k6, CRM 360, B2B y Copiloto 0-PII.
- **Fases 5–6 ✅:** puntos/referidos, segmentos/journeys/RFM-LTV, salud, backups GPG R2, DR, Ayuda v2, Mercado Libre `MCO` y Meta Catalog/CAPI.

## Secuencia hacia Producción (`A1`–`A10` ✅ → `M1` ✅ → `P1`–`P7` → `M2`–`M4` → `Fase 7`)

1. **`A1`–`A10` Auditoría Integral ✅:** cerrada con las 8 suites en verde, CI paralelo SHA-40 y rulesets activos en `develop`/`production`.
2. **`M1` + Rediseño Base (`ADR-056`..`058`) ✅:** rodaje `:4010`, identidad «Titanium & Electric Sky», fuentes WOFF2, Home, Auth animado y 5 vistas `/admin` con gráficas SVG (`Lighthouse 99–100`).
3. **`P1`–`P7` Compuerta Producto (activa):** contrato cerrado en [`PRODUCTION_CONTRACT.md`](PRODUCTION_CONTRACT.md); arranca con **`P1`** (P0 Auth Admin + anchos + Chrome/Mega-menú/`Cmd+K` + Cookies Ley 1581).
4. **`M2`–`M4` Calle (tras `P7`):** Legal + `STG` (`M2`), Go-Live `mundonettech.co` (`M3`) y Meta/ML `MCO` (`M4`), habilitando `Fase 7`.
