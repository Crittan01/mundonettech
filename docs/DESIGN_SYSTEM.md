# Sistema de Diseño, Formularios *Poka-Yoke* y UX — MundoNetTech

> **Documento vivo de Nivel 1.** Define la identidad visual **«Titanium & Electric Sky»**, la escala de layouts, el catálogo de componentes reutilizables (`components/forms/`, `components/admin/ui/`, `components/admin/charts/`), la orquestación de capas UI y los requisitos WCAG 2.1 AA.

## 1. Identidad visual y tokens semánticos (`config/theme.config.ts`)

- **Paleta:** «Titanium & Electric Sky» (`#0EA5E9` como acento principal sobre lienzos titanio/obsidian), expresada al **100 % mediante tokens CSS semánticos OKLCH** con contraste mínimo WCAG AA (`4.5:1` texto normal, `3:1` texto grande y bordes interactivos). Queda prohibido quemar colores hexadecimales o RGB directos en componentes (`guard:boundaries`).
- **Tipografía:** fuentes WOFF2 servidas localmente (`apps/web/public/`) sin dependencias externas bloqueantes; todo monto COP, conteo, fecha y métrica usa `tabular-nums` para alineación vertical estable.
- **Movimiento y CSP:** animaciones ligeras en CSS/GPU (`.mnt-auth-grid`, `.mnt-card-hover`, `components/motion/primitives.tsx`) respetando siempre `@media (prefers-reduced-motion: reduce)` y CSP estricta sin `unsafe-eval`.
- **Aislamiento absoluto de marca:** la marca **«MundoNetTech»** nace exclusivamente en `config/store.config.ts` y los activos de `apps/web/components/brand/`. Los paquetes en `packages/*` permanecen agnósticos a la marca.

## 2. Escala de anchos y arquitectura de layouts

| Superficie | Ancho máximo | Reglas de diseño |
| --- | :---: | --- |
| **Header, Footer, Home, Catálogo (`/productos`, `/categoria/[slug]`, `/marca/[slug]`), PDP, `/comparar`, `/empresas`** | `max-w-[1440px]` | Bandas *full-bleed* para héroes y footer Obsidian + Electric Sky; grilla de 3–4 columnas en escritorio y filtros en sidebar sticky + `Sheet` móvil. |
| **Carrito (`/carrito`) y Mi Cuenta (`/mi-cuenta/*`)** | `max-w-6xl` | Layout 2+1 en carrito con venta cruzada; navegación por pestañas en Mi Cuenta (`Resumen`, `Pedidos`, `Favoritos`, `Direcciones`, `Beneficios`, `Soporte`, `Privacidad`). |
| **Checkout (`/checkout`, `/pagar/[token]`)** | *Shell* enfocado (`max-w-6xl`) | Sin navegación principal, sin footer comercial, sin banners promocionales ni botón flotante de WhatsApp. Stepper visual de 3 pasos. |
| **Legal (`/legal/*`) y Ayuda (`/ayuda/*`)** | `max-w-4xl` | Tipografía editorial `.cms-markdown`, índice anclado y búsqueda instantánea en FAQs. |
| **Auth (`/ingresar`, `/registro`, `/recuperar`, `/admin/login*`)** | `AuthShell` | Dos columnas Obsidian/Sky con tarjeta de alto contraste y formularios `POST` protegidos contra envío pre-hidratación. |
| **Backoffice (`/admin/*`)** | `max-w-[1600px]` | Sidebar oscuro agrupado por dominio RBAC, topbar con breadcrumb, paleta rápida `Cmd+K` y drawer contextual `?`. |

## 3. Biblioteca de formularios *Poka-Yoke* (`apps/web/components/forms/`)

Todos los formularios de Admin y Cliente comparten los 16 controles exportados desde `apps/web/components/forms/index.ts`. **Regla central:** la base de datos y las Server Actions persisten `BigInt` centavos COP, `bps` enteros y minutos enteros; la UI **nunca** expone esas unidades crudas al usuario y convierte mediante aritmética entera exacta (**cero floats**).

| Control | Propósito y validación *Poka-Yoke* |
| --- | --- |
| `CopCurrencyInput` | Muestra y edita pesos formateados (`$ 52.374`, `tabular-nums`), bloquea letras y serializa centavos `BigInt` (`* 100n`) en input oculto. |
| `PercentageBpsInput` | Edita porcentajes humanos (`0–100 %`, hasta 2 decimales) y serializa puntos básicos enteros (`bps`, ej. `15,5 %` → `1550`). |
| `TimeOfDayMinutesInput` | Selector humano `HH:MM` (24 h) serializado a minutos desde medianoche (`0..1439`, ej. `14:00` → `840`). |
| `DurationInput` | Cantidad entera estricta + unidad (`minutos`, `horas`, `días`) con equivalencia visible; serializa total en minutos enteros. |
| `StrictIntegerInput` | Solo dígitos enteros en `[min, max]`, bloquea `e`/`+`/`-`/`.`/letras y muestra sufijo de unidad (`días`, `g`, `cm`, `meses`). |
| `ColombianNitInput` | Solo dígitos (`6–10`) + `-` + máximo 1 dígito de verificación (`0–9`), con cálculo y verificación en vivo del **DV oficial DIAN Módulo 11**. |
| `ColombianDocumentInput` | Reglas dinámicas por tipo (`CC`/`TI` dígitos, `NIT` con DV DIAN, `CE`/`PP` alfanumérico limpio). |
| `ColombianPhoneInput` | Prefijo fijo `+57`, bloqueo de letras, formato `314 306 6212` y serialización E.164 (`+573143066212`). |
| `ValidatedEmailInput` | Normaliza a minúsculas sin espacios y valida `usuario@dominio.tld` en tiempo real pegado al campo. |
| `SocialUrlInput` | Valida por red (`instagram`, `facebook`, `youtube`, `tiktok`, `linkedin`), rechaza dominios cruzados y normaliza `@usuario` a `https://...`. |
| `DaneCombobox` | Combobox WAI-ARIA buscable sin acentos sobre los 33 departamentos y 1.122 municipios DANE (selección única o múltiple con chips). |
| `BusinessHoursBuilder` | Constructor visual L–V, Sáb y Dom/Festivos con vista previa del texto final y alerta preventiva de horarios **Ley 2300 de 2023**. |
| `TitleCaseInput` | Normaliza nombres propios al perder foco (`onBlur`) respetando conectores y siglas (`S.A.S.`, `D.C.`, `USB-C`, `TI`, `LED`). |
| `FieldHelpHint` | Ayuda contextual en español colombiano con etiqueta «Impacta en: ...» y enlace directo a módulos relacionados. |
| `PasswordStrengthInput` | Botón accesible Mostrar/Ocultar + lista viva de criterios de contraseña antes de enviar. |
| `OrderCodeInput` / `OtpCodeInput` | Máscara `MNT-YYYY-NNNN` en mayúsculas y 6 casillas OTP con avance automático y pegado completo. |

## 4. Biblioteca del Backoffice (`components/admin/ui/` y `components/admin/charts/`)

- **Primitivos operativos (`apps/web/components/admin/ui/index.ts`):** `AdminPageHeader`, `AdminCard`, `AdminKpiCard`, `AdminStatusBadge` (`resolveAdminStatusTone`), `AdminEmptyState`, `AdminFilterBar`, `AdminDataTable` (tabla ordenable en escritorio que colapsa a tarjetas legibles en móvil/tablet), `AdminConfirmDialog`, `AdminTabs` / `AdminLinkTabs` (obligatorios en vistas densas como `/admin/configuracion`, `/admin/logistica`, `/admin/posventa`, `/admin/catalogo/[id]`), `AdminMfaReauth` (modal step-up TOTP `≤ 10 min` sin perder el estado del formulario), `CompactStockEditor` y `StorefrontVisibilityChip`.
- **Gráficas SVG vectoriales (`apps/web/components/admin/charts/`):** `Sparkline`, `AreaTrendChart`, `ConversionFunnelChart`, `UvtThresholdMeter`, `SegmentBarChart` y `HealthUptimeStrip`, alimentadas 100 % desde PostgreSQL 17 con trazos semánticos y `tabular-nums`.

## 5. Orquestación de capas UI y accesibilidad

1. **Cero colisión visual en Storefront:**
   - El **banner de Cookies Ley 1581** (`z` inferior, suprimido en `/admin/*`) tiene prioridad absoluta en la primera visita o al incrementarse `privacyPolicyVersion`.
   - El **banner promocional de Home** solo aparece **después** de que el visitante resuelve Cookies y como máximo una vez por sesión.
   - El **botón flotante de WhatsApp** se muestra únicamente en páginas de catálogo y PDP, se reubica automáticamente mientras el banner de Cookies está abierto y se oculta en Checkout y `/admin/*`.
   - El **modo edición *in-place* (`LiveEditMount`)** es opt-in solo para administradores `aal2`, renderiza una barra superior («Salir» vía `POST`) y mantiene 0 % impacto en el caché público de visitantes anónimos.
2. **Compuerta automática `guard:ux-poka-yoke` (`scripts/check-ux-poka-yoke.mjs`):** analiza el AST de todas las fuentes UI (`apps/web/app/**` y `apps/web/components/**`) y bloquea regresiones como etiquetas visibles pidiendo «centavos» o «bps» al usuario, `type="number"` sin guarda estricta en controles monetarios o jerga interna prohibida.
3. **Estándar WCAG 2.1 AA y rendimiento:** `0` violaciones `axe-core` en los 171 escenarios E2E, `0` overflow horizontal en `375 px` y `1440 px`, navegación completa por teclado (skip-link, foco visible, `Esc` en modales/lightbox/drawers) y presupuesto **Lighthouse ≥ 95** en móvil y escritorio.
