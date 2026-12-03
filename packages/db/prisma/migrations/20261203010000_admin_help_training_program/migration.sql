-- Bloque B: Role-based Admin Help & Interactive Training Center
-- Persists per-admin interactive guide progress and helpfulness feedback with
-- strict PostgreSQL CHECK invariants, deny-by-default RLS, and revoked PostgREST roles.

CREATE TABLE "AdminHelpProgress" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "adminUserId" UUID NOT NULL,
  "guideId" VARCHAR(100) NOT NULL,
  "version" INTEGER NOT NULL,
  "currentStep" INTEGER NOT NULL DEFAULT 0,
  "completedAt" TIMESTAMPTZ(6),
  "dismissedAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "AdminHelpProgress_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AdminHelpProgress_adminUserId_fkey"
    FOREIGN KEY ("adminUserId") REFERENCES "AdminUser"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "AdminHelpProgress_guideId_format"
    CHECK ("guideId" ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  CONSTRAINT "AdminHelpProgress_version_positive"
    CHECK ("version" > 0),
  CONSTRAINT "AdminHelpProgress_currentStep_nonnegative"
    CHECK ("currentStep" >= 0),
  CONSTRAINT "AdminHelpProgress_completedAt_valid"
    CHECK ("completedAt" IS NULL OR "completedAt" >= "createdAt"),
  CONSTRAINT "AdminHelpProgress_dismissedAt_valid"
    CHECK ("dismissedAt" IS NULL OR "dismissedAt" >= "createdAt")
);

CREATE UNIQUE INDEX "AdminHelpProgress_adminUserId_guideId_key"
  ON "AdminHelpProgress" ("adminUserId", "guideId");

CREATE INDEX "AdminHelpProgress_adminUserId_updatedAt_idx"
  ON "AdminHelpProgress" ("adminUserId", "updatedAt");

ALTER TABLE "AdminHelpProgress" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AdminHelpProgress" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "AdminHelpProgress" FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE "AdminHelpProgress" FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "AdminHelpProgress" FROM authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'REVOKE ALL ON TABLE "AdminHelpProgress" FROM service_role';
  END IF;
END $$;

CREATE TABLE "AdminHelpFeedback" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "adminUserId" UUID NOT NULL,
  "guideId" VARCHAR(100) NOT NULL,
  "isHelpful" BOOLEAN NOT NULL,
  "comment" VARCHAR(1000),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "AdminHelpFeedback_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AdminHelpFeedback_adminUserId_fkey"
    FOREIGN KEY ("adminUserId") REFERENCES "AdminUser"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "AdminHelpFeedback_guideId_format"
    CHECK ("guideId" ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  CONSTRAINT "AdminHelpFeedback_comment_valid"
    CHECK (
      "comment" IS NULL OR (
        "comment" = btrim("comment")
        AND char_length("comment") >= 1
        AND char_length("comment") <= 1000
        AND "comment" !~ '[[:cntrl:]]'
      )
    )
);

CREATE UNIQUE INDEX "AdminHelpFeedback_adminUserId_guideId_key"
  ON "AdminHelpFeedback" ("adminUserId", "guideId");

CREATE INDEX "AdminHelpFeedback_guideId_isHelpful_idx"
  ON "AdminHelpFeedback" ("guideId", "isHelpful");

ALTER TABLE "AdminHelpFeedback" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AdminHelpFeedback" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "AdminHelpFeedback" FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE "AdminHelpFeedback" FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "AdminHelpFeedback" FROM authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'REVOKE ALL ON TABLE "AdminHelpFeedback" FROM service_role';
  END IF;
END $$;

-- Update legacy release note route to canonical flat /admin/paginas
UPDATE "AdminReleaseNote"
SET "href" = '/admin/paginas'
WHERE "slug" = 'p6-edicion-in-place-opt-in-aal2'
  AND "href" = '/admin/contenido';

-- Seed Bloque B release note for all 8 administrative roles
INSERT INTO "AdminReleaseNote" (
  "slug",
  "version",
  "title",
  "summary",
  "area",
  "href",
  "targetRoles",
  "publishedAt"
)
VALUES (
  'b1-centro-ayuda-capacitacion-por-rol',
  '1.7.0',
  'Centro de capacitación y ayuda adaptado a tu rol',
  'Ahora cuentas con tu plan de Día 1, rutina diaria, flujos E2E, guías paso a paso para los 39 módulos con progreso persistente y glosario filtrado según tus permisos RBAC.',
  'sistema',
  '/admin/ayuda',
  ARRAY[
    'SUPERADMIN',
    'OPERATIONS_MANAGER',
    'STORE_MANAGER',
    'INVENTORY_BUYER',
    'FINANCE_ANALYST',
    'FULFILLMENT',
    'CUSTOMER_SUPPORT',
    'CMS_EDITOR'
  ]::"AdminRole"[],
  TIMESTAMPTZ '2026-12-03T06:00:00Z'
)
ON CONFLICT ("slug") DO NOTHING;
