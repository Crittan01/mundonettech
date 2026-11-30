# Contrato Productivo Maestro — MundoNetTech (`P1`–`P7`)

> **Documento vinculante de Nivel 1 (gobierno de la Compuerta Producto `P1`–`P7`).** Consolida todas las decisiones arquitectónicas, funcionales, visuales y de aceptación cerradas en la Sesión 0 antes de iniciar la implementación hacia `M2` (`STG`) y `M3` (`PRD`).

## 1. Principios rectores y alcance no negociable

1. **Cero demos, 100 % productivo (`ADR-001`):** toda funcionalidad de la Capa Cliente, la Capa Admin y el cableado vivo `Admin ↔ Storefront` se entrega con persistencia real en PostgreSQL 17, validaciones estrictas, concurrencia segura, RLS *deny-by-default* (`enforce_rls_on_new_table`), estados UI reales (`loading` / `empty` / `error` / a11y WCAG 2.1 AA) y pruebas profundas (positivas y negativas). Prohibido dejar *stubs*, mocks en código productivo, `TODO`/`FIXME` o recortes de alcance.
2. **Identidad propia y aislamiento absoluto de marca:** MundoNetTech (`mundonettech.co`) opera bajo la identidad **«Titanium & Electric Sky» (`#0EA5E9`)** con marca centralizada en `config/store.config.ts` y tokens CSS 100 % semánticos en `config/theme.config.ts`. Queda **estrictamente prohibido** filtrar nombres, dominios, colores, textos o prefijos de cualquier proyecto externo o de referencia en código, documentación, pruebas o commits. En **`P1`** se añade una regla automatizada en `guard:boundaries` para bloquear cualquier contaminación.
3. **Respeto integral al stack y contratos vigentes:** Next.js 16 (`proxy.ts`, `'use cache'`, APIs dinámicas async, `output: "standalone"`), React 19, TS strict (`noUncheckedIndexedAccess`, cero `any`), `BigInt` (`INT8`) centavos COP enteros (`ADR-002`), `America/Bogota`, `es-CO` tuteo estricto (`guard:language`), RBAC de 8 roles + MFA TOTP `aal2` + step-up MFA `≤ 10 min` (`ADR-005`).
4. **Ubicación en la hoja de ruta:** la Compuerta Producto **`P1`–`P7`** se ejecuta de forma secuencial entre **`M1` ✅** y **`M2` (`STG`)**. Ningún despliegue a `STG` (`M2`) ni a producción (`M3`) avanza hasta certificar **`P7` `[x]`** en `develop`.

---

## 2. Tabla de Estados `P1`–`P7`

Estados válidos: `[ ]` Pendiente · `[R]` Implementado en rama (pendiente de auditoría) · `[x]` Certificado y fusionado en `develop`.

| Fase | Rama dedicada | Alcance ejecutable resumido | Estado | PR / Certificación |
| --- | --- | --- | :---: | --- |
| **`P1`** | `feat/p1-auth-chrome-cookies` | P0 `/admin/login` (`<Suspense>`, `POST`, paridad Turnstile `LOCAL`), guarda de aislamiento en `guard:boundaries`, escala de anchos productivos, barra de anuncios, Mega-menú + `Cmd+K` y gestor de Cookies Ley 1581 / SIC. | `[x]` | PR `#57` (certificado) |
| **`P2`** | `feat/p2-footer-reviews-banners` | Footer modular full-width, Newsletter en `Contact` + `Consent` + vista Admin, medios de pago sincronizados, WhatsApp contextual + flotante en catálogo/PDP, reseñas verificadas (`featured`) en Home/`ProductCard` y banners promo CMS. | `[x]` | PR `#59` (certificado) |
| **`P3`** | `feat/p3-catalog-pdp-compare` | Rediseño completo de `/productos`, `/categoria/[slug]`, `/marca/[slug]` (2 columnas + `Sheet` móvil + facetas), PDP flagship (lightbox + `360°`/`3D`, variantes, Favoritos, «Avísame cuando vuelva», reseñas + JSON-LD) y `/comparar`. | `[x]` | PR `#60` (certificado) |
| **`P4`** | `feat/p4-checkout-account-b2b` | Carrito 2+1 + venta cruzada, Checkout enfocado (stepper 3 pasos, DANE, COD condicional, retracto Ley 1480, recibo), Mi Cuenta con pestañas/Favoritos/reorden, ruta pública `/rastrear` (OTP), Ayuda/Legal `.cms-markdown` y B2B. | `[x]` | PR `#61` (certificado) |
| **`P5`** | `feat/p5-admin-design-system` | Biblioteca modular `components/admin/ui/` (`AdminDataTable` responsiva a tarjetas, `AdminConfirmDialog`, `AdminMfaReauth`, `StorefrontVisibilityChip`, `CompactStockEditor`) aplicada al 100 % de las 30+ rutas `/admin` y vistas de detalle dedicadas. | `[x]` | PR `#62` (certificado) |
| **`P6`** | `feat/p6-live-wiring-admin-help` | Cableado total en vivo (`StoreSettings` + `storefrontConfig` Zod + Golden Fallback + `updateTag`), resolver de tokens legales/CMS, modo edición in-place opt-in (`aal2`), `/admin/ayuda` + drawer `?` + Novedades por rol en PG + contador RBAC. | `[x]` | PR `#63` (certificado) |
| **`P7`** | `chore/p7-production-certification` | Certificación productiva integral (8 suites completas, `Lighthouse ≥ 95` móvil/escritorio, `k6`, OWASP, `audit:dependencies`, E2E integral Admin ↔ Storefront) y rodaje visual guiado en `:4010` como puerta a `M2`. | `[R]` | Implementado en rama (en auditoría) |

---

## 3. Decisiones cerradas de arquitectura y producto

### 3.1 Bloque 1 — Capa Cliente (`P1`–`P4`)

- **Escala de anchos productivos y Checkout enfocado:**
  - `max-w-[1440px]` en Header, Footer, Home, Catálogo (`/productos`, `/categoria/[slug]`, `/marca/[slug]`), PDP (`/producto/[slug]`), Comparador (`/comparar`) y B2B (`/empresas`, `/propuesta/[token]`), con bandas *full-bleed* donde aporte jerarquía.
  - `max-w-6xl` en Carrito (`/carrito`) y Mi Cuenta (`/mi-cuenta/*`); `max-w-4xl` en Legal (`/legal/*`) y Ayuda (`/ayuda/*`); `max-w-[1600px]` en el lienzo operativo de `/admin`.
  - **Checkout (`/checkout`, `/pagar/[token]`)** usa un *shell* enfocado sin navegación principal, sin footer comercial, sin banners promocionales ni botón flotante de WhatsApp.
- **Chrome global (`P1`):**
  - Barra superior de anuncios descartable alimentada desde `StoreSettings.storefrontConfig`.
  - Header con Mega-menú interactivo de categorías y marcas vivas desde PostgreSQL, buscador rápido **`Cmd+K`** (resultados en vivo con miniatura y precio COP), contador real del carrito, acceso directo a `/rastrear` y menú móvil con acordeón de categorías.
- **Gestor de Cookies Ley 1581 / SIC (`P1`):**
  - Banner fijo inferior (`Solo necesarias`, `Personalizar`, `Aceptar todas`) suprimido automáticamente en `/admin/*`.
  - Modal granular de 4 categorías: *Necesarias* (siempre activa), *Funcionales*, *Analíticas* y *Marketing*.
  - **Gate estricto:** `analytics` (`FunnelMetrics`) y `marketing` (Meta Pixel/CAPI en cliente) permanecen **desactivados por defecto** hasta aceptación explícita.
  - **Trazabilidad y re-consentimiento:** cookie cliente estampada con `privacyPolicyVersion` + persistencia asíncrona de auditoría en PostgreSQL (`Consent` con hash de IP/UA, 0-PII) tanto para visitantes anónimos como autenticados. Al cambiar `privacyPolicyVersion` en Admin, se solicita re-consentimiento automático.
  - Disparador reutilizable «Configurar cookies» disponible en el Footer y en `/legal/cookies`.
- **Footer modular, Newsletter y WhatsApp (`P2`):**
  - Footer *full-width* en estética Obsidian + Electric Sky con 4 columnas: (1) Marca, propuesta de valor, redes configurables y WhatsApp/horarios; (2) Categorías activas vivas desde BD; (3) Atención al cliente, `/rastrear`, garantías, retracto, PQR y enlace oficial SIC; (4) Legal, privacidad, datos personales y «Preferencias de cookies».
  - **Newsletter / Club MundoNetTech:** persiste directamente en **`Contact` + `Consent`** (reutilizando CRM/Lifecycle sin duplicar tablas, con autorización verificable Ley 1581 y enlace de baja en 1 clic) y se consulta desde una vista dedicada de suscriptores en Admin.
  - **Medios de pago y respaldo Colombia:** insignias vectoriales nítidas (Wompi, Visa, Mastercard, PSE, Nequi, Bancolombia, Daviplata + Contraentrega condicional según ajuste del Admin) y cobertura DANE.
  - **WhatsApp:** enlaces contextuales con mensajes prellenados desde configuración central (PDP, Footer, B2B y soporte) **más botón flotante visible únicamente en páginas de catálogo (`/productos`, `/categoria/[slug]`, `/marca/[slug]`) y PDP (`/producto/[slug]`)**, tanto en móvil como en escritorio, reubicado automáticamente cuando el banner de cookies está abierto y **oculto en Checkout y `/admin`**.
- **Reseñas y prueba social (`P2`–`P3`):**
  - Política **100 % compra verificada**: se mantiene `Review.orderItemId @unique` (solo clientes autenticados o sesiones de invitado OTP con ítem entregado pueden enviar reseña; nunca reseñas anónimas sin compra).
  - Migración para añadir `Review.featured` (`Boolean @default(false)` + índice) controlable desde `/admin/resenas`.
  - La sección de Reseñas Verificadas en Home muestra las reseñas publicadas marcadas como `featured` con **fallback automático** a las mejor calificadas publicadas si no hay destacadas.
  - Estrellas + conteo en `ProductCard` (Home, PLP, Categorías, Marcas y relacionados) y módulo completo en PDP (histograma 5→1, lista paginada, formulario verificado y JSON-LD `AggregateRating` emitido solo cuando `reviewCount > 0`).
- **Exploración, Conversión y Posventa (`P3`–`P4`):**
  - Catálogo 2 columnas (sidebar sticky en escritorio + `Sheet` deslizable en móvil con contador «Ver N productos»), chips removibles, rango de precios COP y facetas técnicas reales.
  - PDP con galería interactiva, zoom y **lightbox pantalla completa** (`←`/`→`/`Esc`) integrado con visores `360°`/`3D`; buy-box con variantes/stock real, ahorro, **Favoritos** (`WishlistItem` en `ProductCard`, PDP y pestaña en `/mi-cuenta`), **«Avísame cuando vuelva»** (`BackInStockSubscription` en agotados) y tarjeta «Envío, Pago y Garantía Colombia» (Ley 1480 y control serial/IMEI).
  - Comparador (`/comparar`) con encabezados fijos, filtro «Solo diferencias», resaltado de mejor precio/disponibilidad y CTA al carrito.
  - Carrito 2+1 con steppers validados contra stock real, desglose de descuentos y bloque de venta cruzada; Checkout stepper 3 pasos + DANE + COD condicional + aviso retracto Ley 1480 + recibo imprimible/descargable.
  - **Ruta pública `/rastrear`:** consulta por número de pedido `MNT-YYYY-NNNN` + verificación OTP sin depender del enlace con token privado (complementando `/pedido/[token]`).
  - Mi Cuenta con barra de pestañas (`Resumen`, `Pedidos`, `Favoritos`, `Direcciones`, `Beneficios y Referidos`, `Soporte`, `Privacidad`), línea de tiempo visual y botón de reorden rápida.
  - Ayuda (`/ayuda/*`), Legal (`/legal/*`), CMS (`/pagina/[slug]`) y B2B (`/empresas`, `/propuesta/[token]`) con búsqueda en FAQs y tipografía editorial `.cms-markdown`.

### 3.2 Bloque 2 — Capa Admin (`P1`, `P5`, `P6`)

- **Blindaje P0 de Auth Admin (`P1`):**
  - Envolver toda lectura de `searchParams` en `<Suspense>` en `/admin/login`, `/admin/invitacion`, `/ingresar`, `/registro` y `/verificar-correo` (`0` errores `instant-shell-url-data` de Next.js 16 en `next dev`).
  - Blindar `AdminLoginForm`, `AdminMfaForm` y `CustomerLoginForm` con `method="post"` y guarda de hidratación para impedir que el navegador envíe credenciales por `GET` en la URL.
  - Asegurar paridad Turnstile limpia en `localhost:4010` y `127.0.0.1:4010` **exclusivamente en ambiente `LOCAL`**, preservando el modo *fail-closed* estricto en `STG` y `PRD`.
  - Validar de extremo a extremo el flujo `login → /admin/login/mfa → /admin` en ambos hosts locales.
- **Sistema de diseño unificado `/admin` (`P5`):**
  - Crear la biblioteca modular `apps/web/components/admin/ui/`: `AdminPageHeader`, `AdminCard`, `AdminKpiCard`, `AdminStatusBadge`, `AdminEmptyState`, `AdminFilterBar`, `AdminDataTable` (tabla ordenable en escritorio con conversión automática a tarjetas legibles en móvil/tablet), `AdminConfirmDialog`, `AdminTabs`, `StorefrontVisibilityChip` y `CompactStockEditor`.
  - Modernizar el **100 % de las 30+ rutas de `/admin`** (Comercial, Pedidos y Logística, Clientes y Crecimiento —incluida vista de suscriptores de Newsletter— y Gobierno) sobre el lienzo `max-w-[1600px]`.
  - Consolidar vistas de detalle dedicadas de nivel operativo: `/admin/catalogo/[id]` (editor por secciones), `/admin/pedidos/[id]` (línea de tiempo, pagos y seriales/IMEI), `/admin/crm/[contactId]` (ficha 360°) y `/admin/b2b/[id]`.
- **Step-up MFA unificado (`ADR-005`, `P5`–`P6`):**
  - Unificar el re-autenticado TOTP (`≤ 10 min`) en un componente reutilizable **`AdminMfaReauth`** (modal inline sin perder el estado del formulario en curso) exigido en toda mutación sensible: cambios de `StoreSettings` / régimen fiscal / `privacyPolicyVersion`, rotación/revelado en bóveda `IntegrationCredential`, reembolsos, fusión/reversión de identidades CRM y publicación crítica CMS.
- **Centro de Ayuda embebido y Novedades por rol (`P6`):**
  - Módulo `/admin/ayuda` con guías por área, playbooks operativos y matriz de los 8 roles RBAC.
  - Botón/drawer contextual `?` (atajo teclado `?`, desactivado dentro de inputs) adaptado a la ruta activa de `/admin/*`.
  - **Novedades por rol** con estado de lectura persistido en PostgreSQL por `AdminUser` (tabla con RLS *deny-by-default*) y contador vivo de notificaciones pendientes en la barra lateral filtrado estrictamente por RBAC.

### 3.3 Bloque 3 — Cableado Vivo `Admin ↔ Storefront` (`P1`, `P2`, `P6`)

- **Modelo de persistencia viva y Golden Fallback:**
  - Extender `StoreSettings` con columnas tipadas de primer nivel (`privacyPolicyVersion`, `codEnabled`, `whatsappE164`) más `storefrontConfig` (`JsonB` validado por esquema Zod compartido: barra de anuncios, mensajes WhatsApp por contexto, visibilidad del botón flotante en catálogo/PDP, horarios, correo visible, cobertura DANE, redes sociales activas, medios de pago visibles y promesa de entrega).
  - Reutilizar `CmsPage` / `CmsSectionBlock` / `CmsBlockVersion` para banners promocionales en Home y páginas editoriales/CMS.
  - Mantener **Golden Fallback** tipado en `config/store.config.ts` para que el Storefront jamás falle ni renderice vacíos ante claves aún no editadas.
- **Propagación inmediata con Next.js 16 `'use cache'`:**
  - Catálogo canónico de `cacheTag`: `storefront:layout`, `storefront:settings`, `storefront:cms`, `storefront:catalog`, `storefront:reviews`, `product:<slug>`, `category:<slug>`, `brand:<slug>`.
  - Toda mutación de Admin dispara **`updateTag(...)` inmediato** (sin *stale-while-revalidate*) sobre los tags exactos afectados, validado por prueba E2E de extremo a extremo `Admin → Storefront`.
- **Interpolación centralizada de tokens canónicos (`packages/cms` y `packages/legal-co`):**
  - Resolver central server-side que interpola `{{whatsapp}}`, `{{correo}}`, `{{horario}}`, `{{garantia}}`, `{{promesa_entrega}}`, `{{razon_social}}`, `{{dominio}}`, etc., desde `StoreSettings` + `config/store.config.ts`.
  - Prueba automatizada anti-tokens sin resolver (`{{...}}` prohibidos en salida renderizada) y aviso explícito en Admin para incrementar `privacyPolicyVersion` cuando se edita el aviso de privacidad.
- **Modo edición in-place opt-in (`P6`):**
  - Activable desde `/admin/contenido` mediante cookie dedicada de administrador autenticado (`aal2`).
  - Renderiza barra superior «Modo edición · Salir» (salida vía `POST` + redirección completa para limpiar Router Cache) y captura clics sobre `[data-cms-key]` para abrir el editor exacto en `/admin/contenido`.
  - **Cero impacto en caché público:** los visitantes anónimos reciben 100 % el HTML cacheado sin anotaciones ni overhead.
- **Coherencia Cross-Surface y Orquestación UI:**
  - **Fuente única de verdad en pagos/COD:** habilitar o deshabilitar COD u otros medios en Admin actualiza al instante Footer, tarjeta de PDP y selector de Checkout.
  - **Fuente única de verdad en reseñas:** aprobar, rechazar o marcar `featured` en `/admin/resenas` actualiza al instante Home, `ProductCard`, PDP y JSON-LD `AggregateRating`.
  - **Cero colisión visual:** el banner/modal promocional de Home espera obligatoriamente a que el visitante resuelva el banner de cookies y se muestra máximo una vez por sesión; el botón flotante de WhatsApp (catálogo/PDP) se reubica automáticamente mientras el banner de cookies esté visible.

---

## 4. Criterios de Aceptación y Compuertas por Fase (`P1`–`P7`)

### 4.1 Compuertas automatizadas obligatorias

| Compuerta | Frecuencia obligatoria | Criterio de paso |
| --- | --- | --- |
| `make check` (`guards` + `lint` + `format:check` + `typecheck`) | **Todas (`P1`–`P7`)** | `0` errores, `0` warnings, `0` voseo/ustedeo, `0` contaminación de marca |
| `pnpm test` (`unit` + `integration`) | **Todas (`P1`–`P7`)** | 100 % verde incluyendo pruebas negativas/borde de la fase |
| `pnpm test:rls` + `pnpm db:validate` | **Toda fase con cambios Prisma/SQL** | 100 % tablas con RLS activo, `enforce_rls_on_new_table` y matriz verde |
| `pnpm build` | **Todas (`P1`–`P7`)** | Compilación `standalone` limpia sin errores ni warnings de rutas |
| `pnpm test:e2e` (Playwright + `axe-core` WCAG 2.1 AA) | **Todas (`P1`–`P7`)** | 100 % verde, `0` violaciones `axe` críticas/serias, `0` overflow horizontal en `375 px` y `1440 px` |
| `pnpm test:owasp` | **Todas (`P1`–`P7`)** | 100 % verde (cabeceras, CSRF, cookies, SSRF, auth, PII) |
| `pnpm test:lighthouse` | **Todas (`P1`–`P7`)** | Score **`≥ 95`** en móvil y escritorio en las rutas evaluadas |
| Verificación visual real en `:4010` (`375 px` y `1440 px`) | **Todas (`P1`–`P7`)** | Inspección real en navegador de las rutas tocadas (Storefront y `/admin` con sesión `aal2`) |
| `pnpm test:k6` + `pnpm audit:dependencies` | **`P1`, `P6` y `P7`** | `0` deadlocks, latencia dentro de umbral, `0` vulnerabilidades `high`/`critical` |

### 4.2 Criterios verificables específicos por fase

- **`P1`:** cero errores de hidratación en `next dev` en las 5 rutas de auth; cero envío de credenciales por `GET`; flujo `login → MFA → /admin` verde en `localhost:4010` y `127.0.0.1:4010`; guarda anti-contaminación de marca activa en `guard:boundaries`; anchos productivos aplicados; barra de anuncios + Mega-menú + `Cmd+K` funcionales con datos reales de BD; Cookies Ley 1581 con gate real sobre `analytics`/`marketing`, auditoría en PG y re-consentimiento por versión.
- **`P2`:** Footer 4 columnas completo + Newsletter persistido en `Contact`/`Consent` con baja en 1 clic y visible en Admin; insignias de pago sincronizadas con `StoreSettings`; WhatsApp contextual + botón flotante exclusivo en catálogo/PDP (reubicado con Cookies y ausente en Checkout/`/admin`); `Review.featured` migrado con RLS, carrusel Home con fallback y estrellas en `ProductCard`; banners promo CMS sincronizados post-cookies (1 vez/sesión).
- **`P3`:** PLP 2 columnas + `Sheet` móvil + chips + facetas reales + rango COP; PDP con galería zoom + lightbox teclado (`←`/`→`/`Esc`) + `360°`/`3D`, variantes/stock real, Favoritos (`WishlistItem`), «Avísame cuando vuelva» (`BackInStockSubscription`), tarjeta «Envío, Pago y Garantía Colombia», histograma de reseñas verificadas y JSON-LD `AggregateRating`; Comparador flagship con «Solo diferencias».
- **`P4`:** Carrito 2+1 + venta cruzada + stock real; Checkout en *shell* enfocado (stepper 3 pasos, DANE, COD condicional, aviso retracto Ley 1480, recibo imprimible); Mi Cuenta con pestañas + Favoritos + reorden rápida + Beneficios/Referidos; ruta `/rastrear` (`MNT-YYYY-NNNN` + OTP); Ayuda/FAQs con búsqueda, `.cms-markdown` y B2B (`/empresas`, `/propuesta/[token]`) modernizados.
- **`P5`:** biblioteca `components/admin/ui/` completa + `AdminMfaReauth` aplicados al 100 % de las 30+ rutas `/admin` sin tablas rotas en móvil (`375 px`); vistas dedicadas `/admin/catalogo/[id]`, `/admin/pedidos/[id]`, `/admin/crm/[contactId]`, `/admin/b2b/[id]` y vista de suscriptores de Newsletter operativas con RBAC y `AdminActionLog`.
- **`P6`:** `StoreSettings` ampliado con migración + RLS + `storefrontConfig` Zod + Golden Fallback; `updateTag` inmediato verificado por E2E `Admin → Storefront`; resolver central de tokens legales/CMS con test anti-tokens sin resolver y aviso de versión de privacidad; modo edición in-place opt-in (`aal2`) con cero impacto en caché público; `/admin/ayuda` + drawer contextual `?` + Novedades por rol en PG + contador vivo RBAC en sidebar.
- **`P7`:** las 8 suites completas en verde (`check`, `test`, `test:rls`, `build`, `test:e2e`, `test:owasp`, `test:k6`, `test:lighthouse ≥ 95` móvil/escritorio, `audit:dependencies`), rodaje guiado completo en `:4010` (compra end-to-end + gestión integral `/admin`), actualización final de `docs/STATE.md` y `docs/PLAN.md` liberando el Handoff hacia **`M2` (`STG`)**.

---

## 5. Contrato de Apertura de Sesión (Pre-Flight obligatorio)

Antes de escribir código o migraciones en cualquier fase **`P1`–`P7`**, el agente debe verificar y cumplir el 100 % de estos puntos:

1. **Lectura obligatoria:** leer `AGENTS.md`, `docs/STATE.md`, `docs/PLAN.md` y este `docs/PRODUCTION_CONTRACT.md` (más los documentos de Nivel 1/2 que toque la fase).
2. **Secuencialidad estricta:** confirmar en la **Tabla de Estados (§2)** que la fase inmediatamente anterior esté en **`[x]`** (certificada y fusionada en `develop`). Prohibido arrancar `P(n+1)` si `P(n)` sigue en `[ ]` o `[R]`.
3. **Repositorio limpio:** verificar `git status` limpio, ausencia de PRs de producto abiertos contra `develop` y actualizar `develop` (`git checkout develop && git pull --ff-only origin develop`).
4. **Rama dedicada:** crear la rama exacta de la fase según la Tabla §2 (Implementador) o posicionarse sobre la rama entregada en `[R]` (Auditor).
5. **Stack local verificado:** confirmar PostgreSQL 17 (`:54422` / `:54428` tests) y entorno local (`pnpm db:status` / `:4010`), respetando estrictamente los puertos y filtros Podman `_mundonettech` del host compartido.

---

## 6. Contrato de Cierre de Sesión (Post-Flight obligatorio)

Ninguna fase puede cambiar de estado ni fusionarse si falla **un solo ítem**. El bloqueo es estricto.

### 6.1 Cierre del Agente Implementador (`[ ]` → `[R]`)

1. **Completitud real 100 %:** todos los criterios de la fase (§3 y §4.2) implementados de punta a punta sin *stubs*, mocks productivos ni `TODO`/`FIXME`, usando subagentes paralelos cuando el alcance abarque múltiples paquetes o rutas.
2. **Base de datos y seguridad:** toda tabla o columna nueva en `packages/db/prisma/schema/*.prisma` tiene migración hacia adelante, RLS *deny-by-default*, `CHECK` monetarios `BigInt >= 0`, `AdminActionLog` y step-up MFA donde aplique.
3. **Pruebas y compuertas locales:** ejecutar y aprobar todas las compuertas exigidas para la fase (§4.1), incluyendo pruebas negativas/borde y verificación visual real en `:4010` (`375 px` y `1440 px`).
4. **Documentación y ADRs:** registrar decisiones arquitectónicas nuevas en `docs/DECISIONS.md` (`3–6` líneas por ADR) y actualizar los `packages/<pkg>/README.md` afectados.
5. **Entrega limpia:** marcar la fase como **`[R]`** en `docs/PRODUCTION_CONTRACT.md` y `docs/PLAN.md`, hacer commit con Conventional Commits en la rama de la fase (**sin abrir PR ni tocar `develop`**) y dar paso al **Agente Auditor**.

### 6.2 Cierre del Agente Auditor/Certificador (`[R]` → `[x]`)

1. **Auditoría sin concesiones (0 supuestos):** auditar el **100 % de los archivos modificados/creados** (con subagentes paralelos si es necesario) contra `ARCHITECTURE.md`, `DECISIONS.md` y este contrato: seguridad/RLS/MFA `aal2`, `BigInt`, concurrencia, `'use cache'`/`updateTag`, frontera `config/` ↔ `packages/`, aislamiento de marca, tuteo `es-CO`, cero código muerto y completitud anti-demo.
2. **Remediación total:** corregir y elevar a estándar 100 % productivo cualquier brecha detectada, sin diferir deuda técnica a fases posteriores.
3. **Recertificación completa:** reejecutar todas las compuertas obligatorias (§4.1) tras el último cambio y confirmar visualmente en `:4010` (`375 px` y `1440 px`).
4. **Actualización documental:** cambiar la fase a **`[x]`** en `docs/PRODUCTION_CONTRACT.md` (registrando número de PR) y en `docs/PLAN.md`, actualizar `docs/STATE.md` y el *Handoff* hacia la fase siguiente, manteniendo `guard:docs` (`≤ 13 KB` Nivel 0) en verde.
5. **PR, CI verde y fusión limpia:** subir la rama, abrir PR contra `develop`, esperar **100 % de checks de CI en verde**, ejecutar `gh pr merge --squash --delete-branch`, volver a `develop` actualizado y limpio (`git checkout develop && git pull --ff-only origin develop`), y dar paso al **Implementador** de la siguiente fase.
