# Contrato de Ergonomía Operativa, Formularios Inteligentes (*Poka-Yoke*) y UX Visual (`U1`–`U6`)

> **Documento vinculante de Nivel 1 (gobierno de la Compuerta UX & *Poka-Yoke* `U1`–`U6`).** Eleva el 100 % de los formularios, controles interactivos y densidad visual de la **Capa Admin** y la **Capa Cliente** a un estándar operativo a prueba de errores (*Poka-Yoke*), en idioma de negocio colombiano y con estética unificada **«Titanium & Electric Sky»**, antes de ejecutar pruebas sandbox externas y `M2` (`STG`).

## 1. Principios rectores no negociables

1. **Cero representación cruda de base de datos en pantalla:** PostgreSQL y las Server Actions mantienen **centavos `BigInt` (`ADR-002`)**, **`bps` enteros** y **minutos enteros** intactos por exactitud financiera y compatibilidad; en UI **jamás** se pide al usuario escribir «centavos COP», «puntos básicos (`bps`)», «minutos desde medianoche» ni «códigos DANE separados por coma». El componente formatea, valida en vivo y convierte exactamente a la unidad interna en un campo oculto (usando aritmética entera/`BigInt`, **cero floats**).
2. **Dominio cerrado = control guiado (cero texto libre propenso a errores):** monedas (`COP`), zonas horarias (`America/Bogota`), años UVT, departamentos/municipios DANE, tipos de documento, tipos de descuento, horarios de atención y redes sociales usan listas desplegables, comboboxes buscables o constructores estructurados.
3. **Validación *Poka-Yoke* en tiempo real (campo a campo):** los controles bloquean entradas imposibles (ej. letras en campos numéricos/monetarios/NIT), normalizan al perder foco cuando aporte valor (minúsculas en correos, `@usuario` → URL segura en redes, *Title Case* respetando siglas como `S.A.S.`, `D.C.`, `USB-C`), muestran errores inline pegados al campo (`aria-invalid` + `aria-describedby`) antes de enviar y conservan 100 % la validación server-side Zod/dominio.
4. **Cero jerga interna y claridad de impacto:** todo parámetro operativo explica en español claro colombiano **qué es** y **dónde impacta** (Checkout, Legal, Stock, Footer, PDP) con enlaces directos cuando dependa de otro módulo (por ejemplo, «Entrega propia en Bogotá (zonas locales)» en lugar de «Entrega local Flex», con enlace directo a `/admin/logistica`).
5. **Arquitectura visual limpia (adiós muros de campos):** toda pantalla densa o multi-dominio se organiza con **pestañas (`Tabs`)**, tarjetas agrupadas con jerarquía clara, estados visuales inmediatos (badges de validación, vistas previas en vivo, contadores de caracteres, márgenes calculados) y `0` overflow horizontal en `375 px` y `1440 px` (WCAG 2.1 AA).
6. **Cero demos, 100 % productivo y aislamiento de marca:** prohibido *stubs*, `TODO`/`FIXME`, `any`, colores quemados fuera de tokens CSS semánticos, voseo/ustedeo (`es-CO` tuteo estricto) o cualquier referencia a proyectos externos.

---

## 2. Tabla de Estados `U1`–`U6`

Estados válidos: `[ ]` Pendiente · `[R]` Implementado en rama (pendiente de auditoría) · `[x]` Certificado y fusionado en `develop`.

| Fase | Rama dedicada | Alcance ejecutable completo (funcional + visual) | Estado | PR / Certificación |
| --- | --- | --- | :---: | --- |
| **`U1`** | `feat/u1-smart-forms-and-settings` | Kit universal `apps/web/components/forms/` (16 controles *Poka-Yoke* + pruebas unitarias) + rediseño integral de **`/admin/configuracion` en 4 Tabs**, selectores cerrados, `CopCurrencyInput`, `BusinessHoursBuilder` (Ley 2300), `ColombianNitInput` (DV DIAN), `DaneCombobox`, `SocialUrlInput`, renombrado «Entrega propia en Bogotá» y `FieldHelpHint`. | `[x]` | PR `#70` (`ADR-066`) ✅ |
| **`U2`** | `feat/u2-admin-commercial-ux` | **Admin Comercial 100 %:** `/admin/catalogo` (lista, nuevo y `/[id]` por secciones/tabs con `CopCurrencyInput`, margen % en vivo, validador GS1 GTIN/EAN, unidades g/cm), `/admin/precios` (listas, cupones y paquetes con `CopCurrencyInput` + `PercentageBpsInput` condicional), `/admin/inventario` y `/admin/canales` (`PercentageBpsInput` en comisiones y fórmulas). | `[x]` | PR `#72` (`ADR-067`) ✅ |
| **`U3`** | `feat/u3-admin-ops-logistics-ux` | **Admin Operación, Logística, Pagos y Posventa 100 %:** `/admin/logistica` en Tabs (zonas de **Entrega propia en Bogotá** con `CopCurrencyInput`, `TimeOfDayMinutesInput` `HH:MM`, `DurationInput` y `DaneCombobox` con chips), `/admin/pagos` (`CopCurrencyInput` en COD y créditos), `/admin/pedidos/[id]`, `/admin/facturacion`, `/admin/posventa` (Tabs Retractos/Garantías/PQR) y `/admin/resenas`. | `[x]` | PR `#73` (`ADR-068`) ✅ |
| **`U4`** | `feat/u4-admin-crm-b2b-cms-ux` | **Admin CRM, B2B, Crecimiento, CMS y Gobierno 100 %:** `/admin/crm/*`, `/admin/b2b/*`, `/admin/venta-asistida` (NIT DIAN, teléfono CO, DANE, `$ COP`), `/admin/contenido/*` (asistente de tokens/bloques y redirecciones con vista previa), `/admin/comunicaciones`, `/admin/segmentos`, `/admin/lifecycle`, `/admin/fidelizacion`, `/admin/newsletter`, `/admin/integraciones`, `/admin/usuarios`, `/admin/seguridad` y `/admin/auditoria`. | `[x]` | PR `#74` (`ADR-069`) ✅ |
| **`U5`** | `feat/u5-client-forms-ux` | **Capa Cliente 100 %:** Checkout (`/checkout`, `/pagar/[token]` con `DaneCombobox` buscable, `ColombianDocumentInput` con DV DIAN, `ColombianPhoneInput`, validación inline paso a paso), Mi Cuenta (`/mi-cuenta/*`), B2B (`/empresas`, `/propuesta/[token]`), `/rastrear` (`OrderCodeInput` + `OtpCodeInput`), Auth (`/ingresar`, `/registro`, `/recuperar` con `PasswordStrengthInput`), filtros `$ COP` en PLP, Reseñas PDP, «Avísame», Newsletter y PQR. | `[x]` | PR `#76` (`ADR-070`) ✅ |
| **`U6`** | `chore/u6-ux-poka-yoke-certification` | **Certificación integral *Poka-Yoke* y Visual:** auditoría/guarda anti-regresión (cero «centavos»/«bps» visibles en labels UI, cero inputs numéricos aceptando letras), E2E de controles inteligentes Admin + Cliente, 8 suites completas (`check`, `test`, `test:rls`, `build`, `test:e2e` WCAG AA + `0` overflow, `test:owasp`, `test:k6`, `test:lighthouse ≥ 95`, `audit:dependencies`) y rodaje visual `:4010`. | `[R]` | En auditoría (`ADR-071`) |

---

## 3. Especificación Técnica de Controles Inteligentes (`apps/web/components/forms/`)

Todos los controles viven en `apps/web/components/forms/` (exportados desde `index.ts`), usan exclusivamente tokens CSS semánticos de `config/theme.config.ts`, soportan `disabled`, `required`, `aria-invalid`, `aria-describedby`, preservan compatibilidad total con Server Actions mediante `name` + hidden input serializado cuando aplique, y cuentan con pruebas unitarias en Vitest:

| Componente | Comportamiento *Poka-Yoke* y contrato exacto |
| --- | --- |
| **`CopCurrencyInput`** | Muestra y edita pesos colombianos formateados con separador de miles (`$ 52.374`, `tabular-nums`), bloquea letras y símbolos inválidos en teclado/pegado, permite vacío solo si `optional`, y serializa **centavos enteros exactos (`BigInt * 100n`, cero floats)** en `<input type="hidden" name={name} />`. |
| **`PercentageBpsInput`** | Muestra y edita porcentaje humano (`0` a `100 %`, hasta 2 decimales, p. ej. `15,5 %`), bloquea letras y valores fuera de rango, y serializa **puntos básicos enteros (`bps`, `1550`)** sin aritmética flotante imprecisa. |
| **`TimeOfDayMinutesInput`** | Selector de hora humano (`HH:MM`, 24 h o selector estructurado hora/minuto) que serializa minutos enteros desde medianoche (`0..1439`, ej. `14:00` → `840`). |
| **`DurationInput`** | Selector legible con cantidad numérica estricta + unidad (`minutos`, `horas`, `días`) y vista previa equivalente; serializa el total exacto en minutos enteros. |
| **`StrictIntegerInput`** | Acepta solo dígitos enteros dentro de `[min, max]`, bloquea `e`, `+`, `-` (salvo `allowNegative`), `.` y letras; soporta sufijo visual de unidad (`días`, `g`, `cm`, `meses`, `unidades`). |
| **`ColombianNitInput`** | Solo dígitos (`6–10`) + guion automático + **máximo 1 dígito de verificación (`0–9`)**. Calcula y valida en vivo el **Dígito de Verificación oficial DIAN (Módulo 11)** mostrando confirmación verde o advertencia exacta con el dígito esperado. |
| **`ColombianDocumentInput`** | Combina selector de tipo (`CC`, `NIT`, `CE`, `TI`, `PP`) con reglas dinámicas por tipo: `CC`/`TI` solo dígitos (`6–10`), `NIT` aplica `ColombianNitInput` con DV DIAN, `CE`/`PP` alfanumérico limpio sin espacios ni símbolos. |
| **`ColombianPhoneInput`** | Muestra prefijo fijo `+57`, bloquea letras, formatea visualmente `314 306 6212` (10 dígitos móviles iniciando en `3`, o fijo CO 10 dígitos `60X...`), valida en vivo y serializa **E.164 exacto** (`+573143066212`). |
| **`ValidatedEmailInput`** | Elimina espacios, normaliza a minúsculas, valida estructura completa (`usuario@dominio.tld`, TLD ≥ 2 letras, sin doble punto) en tiempo real con mensaje inline pegado al campo. |
| **`SocialUrlInput`** | Configurado por plataforma (`instagram`, `facebook`, `youtube`, `tiktok`, `linkedin`): acepta `@usuario` o URL de la plataforma exacta, rechaza dominios ajenos (ej. pegar un enlace de Facebook en el campo Instagram) y normaliza a `https://...` limpio. |
| **`DaneCombobox`** | Combobox accesible (teclado `↑`/`↓`/`Enter`/`Esc`, WAI-ARIA `combobox`/`listbox`) con búsqueda instantánea sin acentos sobre el catálogo oficial DANE (`33` departamentos y `1.122` municipios), en modo selección única (Checkout, Direcciones, Identidad Legal) o múltiple con chips removibles (Zonas de entrega propia en `/admin/logistica`). |
| **`BusinessHoursBuilder`** | Constructor estructurado por bloques (**Lunes–Viernes**, **Sábados**, **Domingos y festivos** con toggle «Cerrado» y selectores de hora inicio/fin), vista previa del texto final serializado en `footerBusinessHours` y **alerta preventiva de Ley 2300 de 2023** si supera `7:00–19:00` L–V, `8:00–15:00` Sáb o abre contactos comerciales en domingos/festivos. |
| **`TitleCaseInput`** | Normaliza al perder foco (`onBlur`) a capitalización cuidada de nombres propios respetando conectores (`de`, `del`, `la`, `y`) y siglas técnicas/legales (`S.A.S.`, `S.A.`, `LTDA.`, `D.C.`, `TI`, `USB-C`, `LED`, `UPS`). |
| **`FieldHelpHint`** | Pie de campo homogéneo con descripción clara en español de negocio y etiqueta opcional **«Impacta en: ...»** (más enlace directo opcional a módulos relacionados). |
| **`PasswordStrengthInput`** | Input de contraseña con botón accesible «Mostrar/Ocultar» y lista en vivo de criterios (longitud mínima, mayúscula, minúscula, número, símbolo) para evitar rechazos tras enviar. |
| **`OrderCodeInput` y `OtpCodeInput`** | `OrderCodeInput` formatea automáticamente a mayúsculas el patrón `MNT-YYYY-NNNN`; `OtpCodeInput` ofrece 6 casillas individuales con avance automático, retroceso y pegado de código completo en 1 paso. |

---

## 4. Criterios Detallados por Fase (`U1`–`U6`)

### 4.1 `U1` — Kit `components/forms/` + `/admin/configuracion` en 4 Tabs
- Implementar y probar unitariamente los 16 controles de §3 (pruebas positivas y negativas: letras bloqueadas, DV DIAN válido/inválido, `BigInt` exacto sin floats, `bps` exactos, URLs de redes cruzadas rechazadas, Ley 2300 en horarios, búsqueda DANE sin acentos).
- Rediseñar `/admin/configuracion` usando `AdminTabs` en **4 pestañas claras** (preservando estado del formulario entre pestañas y conservando step-up MFA `AdminMfaReauth` + `saveStoreSettingsAction` intacta):
  1. **Fiscal y Operación:** Régimen tributario, Año UVT (lista desplegable), UVT (`CopCurrencyInput`), Alerta ingresos anuales (`StrictIntegerInput` con equivalencia COP calculada en vivo), Moneda ISO (lista desplegable cerrada `COP`), Zona horaria IANA (lista desplegable cerrada `America/Bogota`), Prefijo y dígitos de consecutivo con vista previa (`MNT-2026-0001`).
  2. **Logística y Pagos:** Envío estándar (`CopCurrencyInput` + `FieldHelpHint` explicando tarifa de respaldo), Promesa de entrega días (`StrictIntegerInput` + «Impacta en: Checkout, órdenes y `/legal/envios-y-entregas`»), Reserva de inventario (`DurationInput` + «Impacta en: bloqueo de stock de pedidos sin pagar»), **«Habilitar entrega propia en Bogotá (zonas locales)»** (reemplazando «Flex» + enlace directo a `/admin/logistica`), Recogida en sede, Contraentrega (COD) y cuadrícula visual de medios de pago Wompi.
  3. **Identidad Legal y Correos:** Tipo de operador, Titular legal (`TitleCaseInput`), NIT/RUT (`ColombianNitInput` con DV DIAN), Ciudad de domicilio (`DaneCombobox`), Dirección de notificación, los 4 correos (`ValidatedEmailInput`), Versión de política de privacidad (semver guiado con aviso Ley 1581), Texto de promesa de entrega y Resumen legal de garantía (con contador de caracteres `360`).
  4. **Tienda, WhatsApp y Campañas:** WhatsApp (`ColombianPhoneInput` `+57` + toggle flotante + plantillas con preview), Constructor de horarios (`BusinessHoursBuilder` + aviso Ley 2300), Cobertura DANE, Redes sociales (`SocialUrlInput` por plataforma), Barra de anuncios y Banner promocional Home (con vista previa compacta).
- Cero ocurrencias de «centavos» o «Flex» visibles en `/admin/configuracion`.

### 4.2 `U2` — Admin Comercial (`/admin/catalogo`, `/admin/precios`, `/admin/inventario`, `/admin/canales`)
- **`/admin/catalogo` (lista, `/nuevo` y `/[id]`):** reemplazar todos los campos de centavos por `CopCurrencyInput` (precio, costo, precio anterior) mostrando **margen bruto % y ganancia `$ COP` calculados en vivo**; validación de dígito de control GS1 en GTIN/EAN; `StrictIntegerInput` con sufijo (`g`, `cm`, `meses`) en peso, dimensiones y garantía; organización por pestañas/secciones limpias en `/catalogo/[id]`.
- **`/admin/precios` (lista, `/nuevo` y `/[tipo]/[id]`):** `CopCurrencyInput` en precios mayoristas, monto fijo de cupón, tope de descuento, subtotal mínimo y paquetes; `PercentageBpsInput` en descuentos porcentuales mostrando **solo el campo relevante** (`%` o `$ COP`) según el tipo seleccionado; validación inline de vigencias (fecha fin > fecha inicio).
- **`/admin/inventario` y `/admin/canales`:** `StrictIntegerInput` en ajustes y alertas de stock (bloqueo de letras y cantidades inválidas); `PercentageBpsInput` en `commissionBps` de Mercado Libre y vista previa clara de fórmula de precio por canal.

### 4.3 `U3` — Admin Operación, Logística, Pagos y Posventa (`/admin/logistica`, `/admin/pagos`, `/admin/pedidos`, `/admin/facturacion`, `/admin/posventa`, `/admin/resenas`)
- **`/admin/logistica`:** reorganizar en Tabs (**Zonas de entrega propia en Bogotá**, **Despachos y guías**, **Aveonline**); formulario de `LocalDeliveryZone` con `CopCurrencyInput` (tarifa base y envío gratis desde), `TimeOfDayMinutesInput` (`HH:MM` para hora de corte), `DurationInput` (promesa de entrega legible) y `DaneCombobox` multi-selección con chips (adiós códigos DANE separados por coma).
- **`/admin/pagos`:** `CopCurrencyInput` en conciliación COD (recaudado/remitido) y emisión de créditos de tienda, con validación inline y diferencias calculadas en vivo.
- **`/admin/pedidos/[id]`, `/admin/facturacion`, `/admin/posventa`, `/admin/resenas`:** Tabs limpios en `/admin/posventa` (Retractos / Garantías / PQR), contadores de caracteres en notas de resolución/moderación, validación inline en asignación de seriales/IMEI y reembolsos.

### 4.4 `U4` — Admin CRM, B2B, Crecimiento, CMS y Gobierno
- **`/admin/crm/*`, `/admin/b2b/*`, `/admin/venta-asistida`:** `ColombianNitInput` (DV DIAN en organizaciones/propuestas), `ColombianPhoneInput`, `ValidatedEmailInput`, `DaneCombobox`, `CopCurrencyInput` en listas de precios y propuestas B2B, Tabs en fichas densas (`/crm/[contactId]`, `/b2b/[id]`).
- **`/admin/contenido/*`, `/admin/comunicaciones`, `/admin/segmentos`, `/admin/lifecycle`, `/admin/fidelizacion`, `/admin/newsletter`:** botones de inserción rápida de tokens canónicos en editores CMS/plantillas de correo (sin memorizar sintaxis), validador inline de rutas origen/destino en redirecciones con vista previa, Tabs en módulos compuestos.
- **`/admin/integraciones`, `/admin/usuarios`, `/admin/seguridad`, `/admin/auditoria`:** guías visuales por proveedor en bóveda, `ValidatedEmailInput` en invitaciones de administradores, `PasswordStrengthInput` en seguridad y filtros claros.

### 4.5 `U5` — Capa Cliente 100 % (Todos los formularios y ergonomía visual)
- **Checkout (`/checkout`, `/pagar/[token]`):** reemplazar `<select>` plano de municipios por `DaneCombobox` buscable (Departamento → Municipio dependiente sin acentos), `ColombianDocumentInput` (CC/NIT con DV DIAN/CE/TI), `ColombianPhoneInput` (`+57`), `ValidatedEmailInput`, validación inline paso a paso que impide avanzar con errores claros junto a cada campo, y jerarquía visual impecable en `375 px` y `1440 px`.
- **Mi Cuenta (`/mi-cuenta/*`):** perfil (`TitleCaseInput`, `ColombianPhoneInput`, `ColombianDocumentInput`), direcciones (`DaneCombobox` buscable + validación inline), privacidad y soporte PQR (contadores y feedback inmediato).
- **Portal B2B (`/empresas`, `/propuesta/[token]`):** `ColombianNitInput` (DV DIAN), `ColombianDocumentInput` en firmante, `ColombianPhoneInput`, `ValidatedEmailInput`, `DaneCombobox`.
- **Rastreo (`/rastrear`) y Auth (`/ingresar`, `/registro`, `/recuperar`, `/verificar-correo`):** `OrderCodeInput` (`MNT-YYYY-NNNN`), `OtpCodeInput` (6 casillas con pegado inteligente), `ValidatedEmailInput` y `PasswordStrengthInput` con requisitos en vivo antes de enviar.
- **Exploración y Conversión (`/productos`, `/categoria/[slug]`, `/marca/[slug]`, `/producto/[slug]`, `/carrito`, Footer):** rango de precios en filtros PLP con `CopCurrencyInput` (bloqueo de letras y formato `$ COP`), validación inline + contadores en Reseñas PDP, «Avísame cuando vuelva», Newsletter y formularios de posventa.

### 4.6 `U6` — Certificación Integral *Poka-Yoke* y Visual
- **Guarda anti-regresión:** prueba automatizada en Vitest/AST que verifique **cero etiquetas UI visibles** en `apps/web/components/` y `apps/web/app/` pidiendo «centavos» o «bps» al usuario final/operador.
- **Pruebas E2E dedicadas:** cubrir en Playwright los flujos reales con controles *Poka-Yoke* (guardar `/admin/configuracion` por Tabs con `$ COP`, DV DIAN y `BusinessHoursBuilder`; crear/editar zona Bogotá en `/admin/logistica` con `HH:MM` y `DaneCombobox`; precio con margen en `/admin/catalogo`; Checkout con `DaneCombobox` buscable y `ColombianDocumentInput`; `/rastrear` con `OrderCodeInput` + `OtpCodeInput`).
- **8 suites completas en verde:** `make check`, `pnpm test`, `pnpm test:rls` (si aplica), `pnpm build`, `pnpm test:e2e` (WCAG 2.1 AA + `0` overflow `375 px`/`1440 px`), `pnpm test:owasp`, `pnpm test:k6`, `pnpm test:lighthouse` (`≥ 95` móvil y escritorio) y `pnpm audit:dependencies`, más rodaje visual completo en `:4010` liberando el paso a pruebas sandbox y `M2` (`STG`).

---

## 5. Compuertas obligatorias por fase (`U1`–`U6`)

| Compuerta | Frecuencia | Criterio |
| --- | --- | --- |
| `make check` (`guards` + `lint` + `format:check` + `typecheck`) | **Todas (`U1`–`U6`)** | `0` errores, `0` warnings, `0` voseo/ustedeo, `0` contaminación de marca |
| `pnpm test` (`unit` + `integration`) | **Todas (`U1`–`U6`)** | 100 % verde incluyendo pruebas negativas/borde de cada control y acción |
| `pnpm build` | **Todas (`U1`–`U6`)** | Build `standalone` limpio |
| `pnpm test:e2e` (Playwright + `axe-core` WCAG 2.1 AA) | **Todas (`U1`–`U6`)** | 100 % verde, `0` violaciones `axe`, `0` overflow `375 px`/`1440 px` |
| `pnpm test:owasp` + `pnpm test:lighthouse` (`≥ 95` móvil/escritorio) | **Todas (`U1`–`U6`)** | 100 % verde en CI y local |
| Verificación visual real en `:4010` (`375 px` y `1440 px`) | **Todas (`U1`–`U6`)** | Inspección interactiva real de formularios, Tabs, errores inline y a11y |
| `pnpm test:k6` + `pnpm audit:dependencies` | **`U1`, `U5` y `U6`** | `0` deadlocks, `0` vulnerabilidades altas/críticas |

---

## 6. Contratos de Apertura y Cierre (Flujo Dual Implementador ↔ Auditor)

### 6.1 Apertura de Sesión (Pre-Flight obligatorio)
1. Leer `AGENTS.md`, `docs/STATE.md`, `docs/PLAN.md` y este `docs/UX_POKA_YOKE_CONTRACT.md` (más `ARCHITECTURE.md`/`SECURITY.md` cuando aplique).
2. Confirmar en la **Tabla §2** que la fase anterior figure **`[x]`** en `develop` (para `U1`, el prerequisito es `P7` `[x]` + PR `#65` Legal en `develop`).
3. Verificar `git status` limpio, ausencia de PRs de producto abiertos y `develop` actualizado (`git checkout develop && git pull --ff-only origin develop`).
4. Crear la rama exacta de la Tabla §2 (Implementador) o posicionarse en la rama `[R]` (Auditor) y verificar stack local (`:4010`/`:54422`).

### 6.2 Cierre del Agente Implementador (`[ ]` → `[R]`)
1. Ejecutar el 100 % del alcance de la fase (§3 y §4) sin *stubs*, `TODO`/`FIXME` ni recortes, usando subagentes paralelos cuando toque múltiples rutas o módulos.
2. Garantizar compatibilidad 100 % con las Server Actions y validaciones backend existentes (cero floats en montos COP/bps, cero pérdida de estado en errores, cero regresiones de `AdminMfaReauth` o `Turnstile`).
3. Aprobar las compuertas obligatorias de la fase (§5), añadir pruebas unitarias/negativas, verificar visualmente en `:4010` (`375 px` y `1440 px`) y registrar ADR en `docs/DECISIONS.md` si se introduce arquitectura reutilizable.
4. Marcar la fase **`[R]`** en `docs/UX_POKA_YOKE_CONTRACT.md` y `docs/PLAN.md`, hacer commit en la rama (**sin abrir PR ni tocar `develop`**) y entregar relevo al **Auditor**.

### 6.3 Cierre del Agente Auditor/Certificador (`[R]` → `[x]`)
1. Auditar el **100 % de los archivos creados/modificados** (sin muestreo, usando subagentes paralelos): exactitud `BigInt`/bps/minutos, validación inline + server-side, accesibilidad teclado/ARIA/WCAG 2.1 AA, `0` overflow `375 px`/`1440 px`, tuteo `es-CO`, aislamiento de marca, cero código muerto y estética «Titanium & Electric Sky».
2. Remediar cualquier brecha sin diferir deuda, reejecutar compuertas (§5) y verificar en `:4010`.
3. Marcar **`[x]`** en `docs/UX_POKA_YOKE_CONTRACT.md` (con número de PR) y `docs/PLAN.md`, actualizar `docs/STATE.md` y el *Handoff* a `U[X+1]` (respetando `guard:docs ≤ 13 KB`).
4. Subir rama, abrir PR contra `develop`, validar **5/5 checks de CI en verde**, ejecutar `gh pr merge --squash --delete-branch`, dejar local limpio en `develop` y dar paso al **Implementador** de la siguiente fase.
