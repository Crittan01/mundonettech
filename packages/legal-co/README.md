# `@mundonettech/legal-co`

Paquete puro de cumplimiento colombiano. No importa marca, configuración, Next ni Prisma: la identidad y los ocho textos viven en `config/legal.config.ts`; las fechas usan `America/Bogota` y cálculos de fecha sola en UTC.

## Contratos

- `buildLegalConfiguration` exige exactamente ocho documentos: términos, privacidad, tratamiento de datos, cookies, retracto/devoluciones, garantías, envíos y PQR. Valida objetos cerrados, slugs, anclas únicas, texto sin HTML/controles, versión semántica, fechas reales, correos y enlaces locales/HTTPS sin credenciales.
- `interpolateLegalText` y `resolveLegalConfiguration` sustituyen server-side los tokens canónicos de tienda (`{{whatsapp}}`, `{{correo}}`, `{{correo_privacidad}}`, `{{horario}}`, `{{garantia}}`, `{{promesa_entrega}}`, `{{plazo_entrega_dias}}`, `{{cobertura_dane}}`, `{{razon_social}}`, `{{dominio}}`, `{{sitio_url}}`, `{{version_privacidad}}`) desde `StoreSettings` + `config/store.config.ts`, lanzando `LegalConfigurationError` ante tokens desconocidos o inseguros y sincronizando `privacyPolicyVersion` en privacidad, tratamiento de datos y cookies.
- `colombianHolidays(year)` calcula los 18 feriados legales entre 1900 y 9999: fijos, Ley Emiliani y semana Santa/feriados dependientes de Pascua mediante Computus gregoriano. Conserva conmemoraciones que coincidan en un mismo día.
- `isColombianBusinessDay` excluye sábados, domingos y festivos. `addColombianBusinessDays` admite conteos enteros acotados y cruza años sin depender del huso del proceso.
- `calculateRetractWindow` aplica cinco días hábiles desde entrega; `evaluateRetractWindow` informa `BEFORE_DELIVERY`, `OPEN` o `CLOSED` incluyendo todo el día local de vencimiento. `calculateBusinessDayDeadline` y las constantes legales (`paymentReversalNoticeBusinessDays`, `habeasDataQueryBusinessDays`, `habeasDataClaimBusinessDays`, `consumerPqrBusinessDays` y sus prórrogas) calculan vencimientos hábiles uniformes para reversión, Hábeas Data y PQR.
- `calculateRetractRefundDeadline` aplica quince días calendario al retracto. `bogotaDateOnly` conserva fechas `YYYY-MM-DD` y exige offset explícito en timestamps de texto. `calculateBusinessDayDeadlineAt` cierra el SLA al final del día hábil inclusivo y `addColombianCalendarMonths` calcula vigencias de garantía con clamp de fin de mes.
- `docs/COMPLIANCE.md` distingue capacidades activas y deberes empresariales/operativos pendientes antes de Go-Live (`M2`/`M3`). Las leyes y decisiones de referencia están enlazadas desde fuentes oficiales.
