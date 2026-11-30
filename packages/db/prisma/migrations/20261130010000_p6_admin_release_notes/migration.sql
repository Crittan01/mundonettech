CREATE TABLE "AdminReleaseNote" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "slug" VARCHAR(80) NOT NULL,
  "version" VARCHAR(32) NOT NULL,
  "title" VARCHAR(160) NOT NULL,
  "summary" VARCHAR(600) NOT NULL,
  "area" VARCHAR(60) NOT NULL,
  "href" VARCHAR(255) NOT NULL,
  "targetRoles" "AdminRole"[] NOT NULL,
  "publishedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdminReleaseNote_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AdminReleaseNoteRead" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "releaseNoteId" UUID NOT NULL,
  "adminUserId" UUID NOT NULL,
  "readAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdminReleaseNoteRead_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "AdminReleaseNoteRead"
  ADD CONSTRAINT "AdminReleaseNoteRead_releaseNoteId_fkey" FOREIGN KEY ("releaseNoteId") REFERENCES "AdminReleaseNote"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "AdminReleaseNoteRead_adminUserId_fkey" FOREIGN KEY ("adminUserId") REFERENCES "AdminUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX "AdminReleaseNote_slug_key" ON "AdminReleaseNote"("slug");
CREATE INDEX "AdminReleaseNote_publishedAt_id_idx" ON "AdminReleaseNote"("publishedAt" DESC, "id" DESC);
CREATE UNIQUE INDEX "AdminReleaseNoteRead_releaseNoteId_adminUserId_key" ON "AdminReleaseNoteRead"("releaseNoteId", "adminUserId");
CREATE INDEX "AdminReleaseNoteRead_adminUserId_readAt_idx" ON "AdminReleaseNoteRead"("adminUserId", "readAt");

ALTER TABLE "AdminReleaseNote"
  ADD CONSTRAINT "AdminReleaseNote_slug_format" CHECK ("slug" ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  ADD CONSTRAINT "AdminReleaseNote_version_nonempty" CHECK ("version" = btrim("version") AND char_length("version") BETWEEN 1 AND 32 AND "version" !~ '[[:cntrl:]]'),
  ADD CONSTRAINT "AdminReleaseNote_title_nonempty" CHECK ("title" = btrim("title") AND char_length("title") BETWEEN 1 AND 160 AND "title" !~ '[[:cntrl:]]'),
  ADD CONSTRAINT "AdminReleaseNote_summary_nonempty" CHECK ("summary" = btrim("summary") AND char_length("summary") BETWEEN 1 AND 600 AND "summary" !~ '[[:cntrl:]]'),
  ADD CONSTRAINT "AdminReleaseNote_area_valid" CHECK ("area" IN ('operacion', 'comercial', 'pedidos', 'clientes', 'finanzas', 'sistema')),
  ADD CONSTRAINT "AdminReleaseNote_href_admin" CHECK ("href" ~ '^/admin(?:/[a-z0-9-]+)*$'),
  ADD CONSTRAINT "AdminReleaseNote_targetRoles_nonempty" CHECK (cardinality("targetRoles") > 0);

CREATE TRIGGER "AdminReleaseNoteRead_append_only" BEFORE UPDATE OR DELETE ON "AdminReleaseNoteRead"
FOR EACH ROW EXECUTE FUNCTION "prevent_append_only_mutation"();

ALTER TABLE "AdminReleaseNote" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AdminReleaseNote" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "AdminReleaseNote" FROM PUBLIC, anon, authenticated, service_role;

ALTER TABLE "AdminReleaseNoteRead" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AdminReleaseNoteRead" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "AdminReleaseNoteRead" FROM PUBLIC, anon, authenticated, service_role;

INSERT INTO "AdminReleaseNote" (
  "slug", "version", "title", "summary", "area", "href", "targetRoles", "publishedAt"
) VALUES
  (
    'p6-centro-ayuda-y-atajo-contextual',
    '1.6.0',
    'Centro de ayuda operativo y guía contextual (?)',
    'Consulta playbooks por área, matriz de permisos de los ocho roles y abre la guía de la pantalla actual en cualquier momento con la tecla ? o el botón de ayuda.',
    'sistema',
    '/admin/ayuda',
    ARRAY['SUPERADMIN', 'OPERATIONS_MANAGER', 'STORE_MANAGER', 'INVENTORY_BUYER', 'FULFILLMENT', 'CUSTOMER_SUPPORT', 'FINANCE_ANALYST', 'CMS_EDITOR']::"AdminRole"[],
    '2026-11-30T00:00:00Z'::timestamptz
  ),
  (
    'p6-cableado-vivo-storefront-y-tokens',
    '1.6.0',
    'Cableado vivo de configuración y tokens legales',
    'Los cambios en barra de anuncios, medios de pago, WhatsApp, horarios, promesa de entrega y versión de privacidad se propagan al instante hacia la tienda y los textos legales.',
    'sistema',
    '/admin/configuracion',
    ARRAY['SUPERADMIN', 'OPERATIONS_MANAGER', 'STORE_MANAGER', 'CMS_EDITOR']::"AdminRole"[],
    '2026-11-30T00:01:00Z'::timestamptz
  ),
  (
    'p6-edicion-in-place-opt-in-aal2',
    '1.6.0',
    'Modo de edición directa en tienda con sesión MFA',
    'Activa el modo de edición opt-in desde Contenido para resaltar zonas editables de la tienda sin afectar la caché de los visitantes ni exponer borradores.',
    'comercial',
    '/admin/contenido',
    ARRAY['SUPERADMIN', 'OPERATIONS_MANAGER', 'STORE_MANAGER', 'CMS_EDITOR']::"AdminRole"[],
    '2026-11-30T00:02:00Z'::timestamptz
  ),
  (
    'p6-editor-compacto-stock-y-catalogo',
    '1.6.0',
    'Ajuste rápido de stock en catálogo y precios',
    'Ajusta existencias por bodega directamente desde la ficha de cada producto con control de seriales, bloqueos ordenados y trazabilidad completa en el kardex.',
    'comercial',
    '/admin/catalogo',
    ARRAY['SUPERADMIN', 'OPERATIONS_MANAGER', 'STORE_MANAGER', 'INVENTORY_BUYER']::"AdminRole"[],
    '2026-11-30T00:03:00Z'::timestamptz
  ),
  (
    'p6-tablero-operativo-y-posventa',
    '1.6.0',
    'Contadores en vivo por rol y flujo de despacho',
    'Revisa las alertas pendientes filtradas según tu rol directamente en la barra lateral y prioriza pedidos, entregas locales, retractos, garantías y casos PQR.',
    'pedidos',
    '/admin/hoy',
    ARRAY['SUPERADMIN', 'OPERATIONS_MANAGER', 'FULFILLMENT', 'CUSTOMER_SUPPORT']::"AdminRole"[],
    '2026-11-30T00:04:00Z'::timestamptz
  ),
  (
    'p6-finanzas-rfm-y-conciliacion',
    '1.6.0',
    'Vigilancia 3.500 UVT, análisis RFM y conciliación',
    'Monitorea ingresos netos descontando anulaciones y reembolsos ejecutados, revisa la vigilancia fiscal diaria y concilia movimientos de canales y facturación.',
    'finanzas',
    '/admin/finanzas',
    ARRAY['SUPERADMIN', 'OPERATIONS_MANAGER', 'FINANCE_ANALYST']::"AdminRole"[],
    '2026-11-30T00:05:00Z'::timestamptz
  )
ON CONFLICT ("slug") DO NOTHING;
