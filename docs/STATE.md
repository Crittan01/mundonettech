# Estado Actual del Proyecto — MundoNetTech (`mundonettech.co`)

> **Documento vivo de Nivel 0 (≤ 120 lín., cero bitácoras).** Mapa en [`INDEX.md`](INDEX.md).

## Fotografía ejecutiva

- **Estado:** **Fases 0–6 ✅ · `A1`–`A10` ✅ · `M1`–`V3` ✅ · `P1`–`P7` + Legal CO (`#65`) ✅ · activa Compuerta UX & *Poka-Yoke* `U1`–`U6` ([`UX_POKA_YOKE_CONTRACT.md`](UX_POKA_YOKE_CONTRACT.md)) · sigue Sandbox + `M2`–`M4` · `Fase 7` congelada**.
- **Operación:** `mundonettech.co` · `MNT-YYYY-NNNN` · Retail/mayorista tech CO · **`NO_RESPONSABLE_IVA`** (`3.500 UVT`, `ADR-009`).
- **Inventario real:** `807` fuentes AST (`148` módulos `packages/*`), `31` págs. Cliente, `46` `/admin`, `33` APIs, `135` tablas PG 17 (`52` mig., `637` índices, `2.343` RLS) y `2.214` pruebas + `136` E2E (`ADR-001`..`068`).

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

## Secuencia hacia Producción (`A1`–`A10` ✅ → `M1` ✅ → `P1`–`P7` ✅ → `U1`–`U6` → `M2`–`M4` → `Fase 7`)

1. **`A1`–`A10` ✅ · `M1`–`V3` ✅ · `P1`–`P7` + Legal CO (`#65`) ✅:** base certificada (`135` tablas, `2.343` RLS, `112` E2E WCAG AA, OWASP, `k6`, Lighthouse `98–100`, identidad legal en BD sin PII en Git).
2. **`U1`–`U6` Compuerta UX & *Poka-Yoke* (activa):** contrato en [`UX_POKA_YOKE_CONTRACT.md`](UX_POKA_YOKE_CONTRACT.md); **`U1` (`#70`) ✅ · `U2` (`#72`) ✅ · `U3` (`#73`) ✅** (kit `components/forms/`, Configuración, Comercial y Operación/Logística/Pagos/Posventa 100 %), sigue **`U4`** (Admin CRM, B2B, Crecimiento, CMS y Gobierno).
3. **Sandbox local + `M2`–`M4` Calle (tras `U6`):** pruebas reales Cloudflare/Resend/Wompi/Aveonline/MeLi en `LOCAL` → `STG` (`M2`), Go-Live `mundonettech.co` (`M3`) y Canales PRD (`M4`), habilitando `Fase 7`.
