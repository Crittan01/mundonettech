ALTER TABLE "Customer"
  ADD COLUMN "documentType" CHAR(2),
  ADD COLUMN "documentNumber" VARCHAR(30);

ALTER TABLE "Customer" ADD CONSTRAINT "Customer_document_valid" CHECK (
  (("documentType" IS NULL) = ("documentNumber" IS NULL)) AND
  ("documentType" IS NULL OR "documentType" IN ('12', '13', '22', '31', '41')) AND
  ("documentNumber" IS NULL OR
    ("documentType" IN ('12', '13') AND "documentNumber" ~ '^[0-9]{6,10}$') OR
    ("documentType" = '31' AND "documentNumber" ~ '^[0-9]{6,10}-[0-9]$') OR
    ("documentType" IN ('22', '41') AND "documentNumber" ~ '^[A-Z0-9]{3,30}$'))
);

CREATE OR REPLACE FUNCTION "enforce_customer_anonymization"() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD."status" = 'ANONYMIZED' THEN
    RAISE EXCEPTION 'Anonymized customers are immutable and cannot be deleted' USING ERRCODE = '55000';
  END IF;
  IF NEW."status" = 'ANONYMIZED' THEN
    IF NEW."authUserId" IS NOT NULL OR NEW."givenName" IS NOT NULL OR NEW."familyName" IS NOT NULL OR
       NEW."phoneE164" IS NOT NULL OR NEW."documentType" IS NOT NULL OR NEW."documentNumber" IS NOT NULL OR
       NEW."loyaltyPoints" <> 0 OR NEW."deletedAt" IS NULL OR
       NEW."email" <> 'anon-' || replace(NEW."id"::text, '-', '') || '@anonymized.invalid' THEN
      RAISE EXCEPTION 'Customer anonymization must remove every direct identifier' USING ERRCODE = '55000';
    END IF;
    IF to_jsonb(NEW) - ARRAY['authUserId','email','givenName','familyName','phoneE164','documentType','documentNumber','status','loyaltyPoints','deletedAt','updatedAt'] IS DISTINCT FROM
       to_jsonb(OLD) - ARRAY['authUserId','email','givenName','familyName','phoneE164','documentType','documentNumber','status','loyaltyPoints','deletedAt','updatedAt'] THEN
      RAISE EXCEPTION 'Customer anonymization only removes personal data' USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" <> NEW."status" AND NOT (OLD."status" = 'GUEST' AND NEW."status" = 'ACTIVE') THEN
    RAISE EXCEPTION 'Invalid customer status transition' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;
