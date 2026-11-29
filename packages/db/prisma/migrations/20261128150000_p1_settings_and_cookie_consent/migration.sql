ALTER TYPE "ConsentPurpose" ADD VALUE IF NOT EXISTS 'FUNCTIONAL';

ALTER TABLE "StoreSettings"
  ADD COLUMN "privacyPolicyVersion" VARCHAR(50) NOT NULL DEFAULT '1.1.0',
  ADD COLUMN "storefrontConfig" JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE "StoreSettings"
  ADD CONSTRAINT "StoreSettings_privacyPolicyVersion_not_blank"
    CHECK ("privacyPolicyVersion" = btrim("privacyPolicyVersion") AND char_length("privacyPolicyVersion") > 0),
  ADD CONSTRAINT "StoreSettings_storefrontConfig_object"
    CHECK (jsonb_typeof("storefrontConfig") = 'object');

ALTER TABLE "Consent"
  ALTER COLUMN "customerId" DROP NOT NULL,
  ADD COLUMN "anonymousSubjectHash" BYTEA;

ALTER TABLE "Consent"
  ADD CONSTRAINT "Consent_subject_exclusive"
    CHECK (
      ("customerId" IS NOT NULL AND "anonymousSubjectHash" IS NULL)
      OR ("customerId" IS NULL AND "anonymousSubjectHash" IS NOT NULL AND octet_length("anonymousSubjectHash") = 32)
    );

CREATE INDEX "Consent_anonymousSubjectHash_purpose_occurredAt_idx"
  ON "Consent"("anonymousSubjectHash", "purpose", "occurredAt");

CREATE OR REPLACE FUNCTION "validate_consent_revocation"() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE original "Consent";
BEGIN
  IF NEW."customerId" IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('growth-customer:' || NEW."customerId"::text, 0));
    IF NEW."status" = 'GRANTED' AND NOT EXISTS (
      SELECT 1 FROM "Customer" WHERE "id" = NEW."customerId" AND "status" IN ('GUEST', 'ACTIVE') AND "deletedAt" IS NULL FOR SHARE
    ) THEN
      RAISE EXCEPTION 'Consent grants require an available customer' USING ERRCODE = '23514';
    END IF;
    IF NEW."status" = 'REVOKED' THEN
      SELECT * INTO original FROM "Consent" WHERE "id" = NEW."revokesId" FOR SHARE;
      IF original."id" IS NULL OR original."status" <> 'GRANTED' OR
         original."customerId" IS DISTINCT FROM NEW."customerId" OR original."purpose" <> NEW."purpose" THEN
        RAISE EXCEPTION 'a revocation must reference a grant for the same customer and purpose' USING ERRCODE = '23514';
      END IF;
    END IF;
  ELSE
    IF NEW."anonymousSubjectHash" IS NULL OR octet_length(NEW."anonymousSubjectHash") <> 32 THEN
      RAISE EXCEPTION 'Anonymous consent requires a 32-byte subject hash' USING ERRCODE = '23514';
    END IF;
    PERFORM pg_advisory_xact_lock(
      hashtextextended('cookie-anon:' || encode(NEW."anonymousSubjectHash", 'hex'), 0)
    );
    IF NEW."status" = 'REVOKED' THEN
      SELECT * INTO original FROM "Consent" WHERE "id" = NEW."revokesId" FOR SHARE;
      IF original."id" IS NULL OR original."status" <> 'GRANTED' OR
         original."customerId" IS NOT NULL OR
         original."anonymousSubjectHash" IS DISTINCT FROM NEW."anonymousSubjectHash" OR
         original."purpose" <> NEW."purpose" THEN
        RAISE EXCEPTION 'an anonymous revocation must reference a grant for the same anonymous subject and purpose' USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
