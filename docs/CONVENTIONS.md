# Convenciones de Ingeniería, Git, Pruebas y Guardas CI — MundoNetTech

> **Documento vivo de Nivel 1.** Consolida los estándares técnicos obligatorios en código, Next.js 16, PostgreSQL 17, Git y los 8 guardas automáticos ejecutados por `make check` y GitHub Actions.

## 1. Estándares de código y TypeScript

- **TypeScript estricto en todo el monorepo:** `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true` y **cero `any`**. Valida toda entrada externa (formularios, webhooks, JSONB, query params) con esquemas Zod cerrados (`.strict()`).
- **Exactitud financiera (`ADR-002`):** todo monto monetario usa **`BigInt` (`INT8`) en centavos COP enteros** (`CHECK >= 0`, cero floats ni `INT4` monetario). En UI se usan siempre los componentes de `apps/web/components/forms/` (`CopCurrencyInput`, `PercentageBpsInput`) con aritmética entera exacta.
- **Exactitud horaria:** todas las reglas de negocio y SLA legales operan en `America/Bogota` (`UTC-5`); timestamps de texto requieren `Z` u offset explícito y los cálculos de fecha pura operan en UTC para ser independientes del huso del host.
- **Concurrencia e idempotencia:** mutaciones críticas de inventario, checkout, pagos, cupones, redirecciones y canales usan transacciones serializadas / advisory locks (`pg_advisory_xact_lock`), `SELECT ... FOR UPDATE`, `IdempotencyKey` con `requestHash` y versionado optimista.

## 2. Reglas Next.js 16 y React 19

- **Proxy y APIs dinámicas async:** el borde de sesión, CSRF, redirecciones y cabeceras vive en `apps/web/proxy.ts` (nunca `middleware.ts`). Toda lectura de `params`, `searchParams`, `cookies()` y `headers()` es `async` y se aísla en `<Suspense>` en rutas bajo `cacheComponents`.
- **Caché explícita (`'use cache'`) e invalidación inmediata (`updateTag`):**
  - Toda lectura pública cacheada declara `cacheLife(...)` y `cacheTag(...)` sobre el catálogo canónico: `storefront:layout`, `storefront:header`, `storefront:footer`, `storefront:home`, `storefront:settings`, `storefront:cms`, `storefront:catalog`, `storefront:reviews`, `legal`, `legal:documents`, `legal:doc:<slug>`, `help-center`, `cms`, `seo`, `sitemap`, `product:<slug>`, `category:<slug>`, `brand:<slug>`.
  - Toda mutación en Server Actions de Admin invoca **`updateTag(...)` inmediato** (no `revalidateTag(..., "max")`) para garantizar consistencia *read-your-own-writes* entre Admin y Storefront.
- **Formularios seguros:** todos los formularios de autenticación y mutación declaran `method="post"` con guarda de hidratación (`useHydrated`) para impedir envíos accidentales por `GET`.
- **Empaquetado:** `output: "standalone"` verificado con `pnpm build` y probado realmente sobre `127.0.0.1:4110` en `test:e2e`, `test:owasp`, `test:k6` y `test:lighthouse`.

## 3. Fronteras del monorepo, marca e idioma

- **Frontera `config/` ↔ `packages/*`:** identidad, marca **«MundoNetTech»**, tema y textos legales residen exclusivamente en `config/`. Los paquetes en `packages/*` son reutilizables y no importan `config/` ni `apps/web`.
- **Aislamiento absoluto de marca:** prohibido introducir nombres, dominios, colores o prefijos de proyectos externos en código, documentación, pruebas o commits (`guard:boundaries`).
- **Idioma estricto (`guard:language`):**
  - UI, mensajes de error y correos en español de Colombia (`es-CO`) con **tuteo estricto** (voseo y ustedeo bloqueados en CI).
  - Código, esquema Prisma, nombres de símbolos y **Conventional Commits** en inglés (`feat:`, `fix:`, `docs:`, `chore:`, `ci:`, `refactor:`, `test:`).
  - Documentación en `docs/` y `README.md` en español, viva y sin bitácoras fechadas (`ADR-018`).

## 4. Higiene Git, ramas y flujo de cambios

- **Ramas protegidas:** `develop` y `production` tienen rulesets activos; prohibido push directo o force-push. Toda integración entra por PR con `ci/verify` (todos los planos en verde, incluido `secret-scan`) y `gh pr merge --squash --delete-branch`. `develop → production` exige aprobación humana explícita.
- **Flujo dual (Implementador ↔ Auditor):** cuando se ejecutan bloques grandes, el Implementador entrega `[R]` en rama dedicada (sin abrir PR) y un Auditor independiente verifica el 100 % de los archivos, cierra brechas, marca `[x]` y fusiona en verde.
- **Temporales y secretos:** `tmp/` está en `.gitignore` (`make clean-tmp`); jamás versionar `.env*` (salvo `.env.example`), dumps, llaves privadas, reportes Playwright ni artefactos generados (`.gitleaks.toml` + `guard:git`).
- **Host compartido:** prohibido `npm/pnpm -g`, `corepack` global, `sudo`/`dnf` y `pkill`/`killall` genéricos; usar únicamente PIDs propios, puertos reservados (`:4010`, `:4110`, `:54420..54429`) y filtros Podman acotados a `_mundonettech`.

## 5. Los 8 guardas automáticos (`pnpm guards` / `make check`)

| Guarda | Script | Qué bloquea en CI |
| --- | --- | --- |
| `guard:docs` | `scripts/check-docs.mjs` | Presupuesto Nivel 0 `≤ 13 KB` (`AGENTS.md` ≤ 120, `STATE.md` ≤ 120, `PLAN.md` ≤ 160), encabezados o archivos fechados, `_archive/`, bitácoras y paquetes sin `README.md`. |
| `guard:git` | `scripts/check-git-hygiene.mjs` | Archivos `.env*` prohibidos, llaves/dumps/logs/artefactos versionados o ausencia de `.gitignore`/`.gitleaks.toml`. |
| `guard:language` | `scripts/check-language.mjs` | Voseo y ustedeo en UI, docs y textos públicos (`es-CO` tuteo obligatorio). |
| `guard:boundaries` | `scripts/check-boundaries.mjs` | Imports cruzados ilegales entre capas, colores quemados fuera de tokens semánticos y contaminación de marca. |
| `guard:ast` | `scripts/check-ast.mjs` | Regresiones estructurales AST, exports rotos, familias de caché y claves de entorno no registradas. |
| `guard:security-surface` | `scripts/check-security-surface.mjs` | Server Actions y Route Handlers sin guardas de autenticación, RBAC, MFA, Origin/CSRF o validación. |
| `guard:ux-poka-yoke` | `scripts/check-ux-poka-yoke.mjs` | Etiquetas UI visibles pidiendo «centavos» o «bps», jerga prohibida o inputs numéricos/monetarios sin control *Poka-Yoke*. |
| `guard:test-env` | `scripts/check-test-env.mjs` | Ejecución de pruebas contra bases remotas, credenciales PRD o sin `EMAIL_SEND_DISABLED=1`. |

## 6. Pirámide de pruebas

1. **Estáticas:** `make check` (`guards` + `eslint --max-warnings 0` + `prettier --check` + `turbo typecheck` + `tsc --noEmit`).
2. **Unitarias y dominio (`pnpm test:unit`):** Vitest de dominio, guardas, formularios *Poka-Yoke*, legal-co, tokens CMS, rutas públicas y seguridad.
3. **Integración y RLS (`pnpm test:integration`, `pnpm test:rls`, `verify-security-posture`):** PostgreSQL 17 real desechable en `:54428`, matriz exacta de `2.377` casos RLS sobre `137` tablas y manifiesto de constraints/índices/triggers.
4. **End-to-End, Seguridad y Rendimiento (`pnpm test:e2e`, `test:owasp`, `test:k6`, `test:lighthouse`, `audit:dependencies`):** artefacto `.next/standalone` real en `:4110`, 180 escenarios Playwright + `axe-core` WCAG 2.1 AA, contención real `k6` (`0` deadlocks) y Lighthouse `≥ 95` móvil/escritorio.
