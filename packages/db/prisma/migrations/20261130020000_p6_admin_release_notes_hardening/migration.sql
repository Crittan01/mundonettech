UPDATE "AdminReleaseNote"
SET "targetRoles" = ARRAY['SUPERADMIN', 'OPERATIONS_MANAGER', 'STORE_MANAGER', 'FINANCE_ANALYST']::"AdminRole"[]
WHERE "slug" = 'p6-cableado-vivo-storefront-y-tokens';

ALTER TABLE "AdminReleaseNote"
  DROP CONSTRAINT "AdminReleaseNote_targetRoles_nonempty",
  ADD CONSTRAINT "AdminReleaseNote_targetRoles_nonempty" CHECK (
    cardinality("targetRoles") BETWEEN 1 AND 8
    AND array_ndims("targetRoles") = 1
    AND array_position("targetRoles", NULL) IS NULL
  );

CREATE OR REPLACE FUNCTION "enforce_admin_release_note_history"()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'AdminReleaseNote records cannot be deleted'
      USING ERRCODE = '55000';
  END IF;
  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."slug" IS DISTINCT FROM OLD."slug"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'AdminReleaseNote identity columns are immutable'
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION "enforce_admin_release_note_history"() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER "AdminReleaseNote_protect_history"
  BEFORE UPDATE OR DELETE ON "AdminReleaseNote"
  FOR EACH ROW
  EXECUTE FUNCTION "enforce_admin_release_note_history"();
