ALTER TABLE "IntegrationCredential"
  ADD COLUMN "secretVersion" INTEGER NOT NULL DEFAULT 1,
  ADD CONSTRAINT "IntegrationCredential_secretVersion_positive" CHECK ("secretVersion" >= 1);

ALTER TABLE "Order"
  ADD COLUMN "shippingOriginMunicipalityCode" VARCHAR(5),
  ADD COLUMN "shippingCredentialVersion" INTEGER,
  ADD CONSTRAINT "Order_shippingOriginMunicipalityCode_format"
    CHECK ("shippingOriginMunicipalityCode" IS NULL OR "shippingOriginMunicipalityCode" ~ '^[0-9]{5}$'),
  ADD CONSTRAINT "Order_shippingCredentialVersion_positive"
    CHECK ("shippingCredentialVersion" IS NULL OR "shippingCredentialVersion" >= 1);

ALTER TABLE "ShipmentPackage"
  ADD COLUMN "credentialVersion" INTEGER,
  ADD COLUMN "credentialFingerprint" VARCHAR(64),
  ADD CONSTRAINT "ShipmentPackage_credentialVersion_positive"
    CHECK ("credentialVersion" IS NULL OR "credentialVersion" >= 1),
  ADD CONSTRAINT "ShipmentPackage_credentialFingerprint_hex"
    CHECK ("credentialFingerprint" IS NULL OR "credentialFingerprint" ~ '^[0-9a-f]{64}$');

CREATE OR REPLACE FUNCTION "enforce_integration_credential_immutability"() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF OLD."revokedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'revoked integration credentials are immutable' USING ERRCODE = '55000';
  END IF;
  IF NEW."id" IS DISTINCT FROM OLD."id" OR
     NEW."provider" IS DISTINCT FROM OLD."provider" OR
     NEW."environment" IS DISTINCT FROM OLD."environment" OR
     NEW."accountName" IS DISTINCT FROM OLD."accountName" OR
     NEW."createdByAdminUserId" IS DISTINCT FROM OLD."createdByAdminUserId" OR
     NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'integration credential identity is immutable' USING ERRCODE = '55000';
  END IF;
  IF NEW."secretVersion" < OLD."secretVersion" THEN
    RAISE EXCEPTION 'integration credential secretVersion is monotonic' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION "enforce_order_f3_4_snapshots"() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW."anonymizedAt" IS NOT NULL THEN
    IF NEW."buyerDocumentTypeSnapshot" IS NOT NULL OR NEW."buyerDocumentNumberSnapshot" IS NOT NULL OR
       NEW."buyerTaxRegimeSnapshot" IS NOT NULL OR NEW."deliveryLatitudeE6" IS NOT NULL OR NEW."deliveryLongitudeE6" IS NOT NULL THEN
      RAISE EXCEPTION 'Anonymized orders cannot restore fiscal identities or coordinates' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."orderStatus" <> 'PENDING' AND (
    NEW."buyerDocumentTypeSnapshot" IS DISTINCT FROM OLD."buyerDocumentTypeSnapshot" OR
    NEW."buyerDocumentNumberSnapshot" IS DISTINCT FROM OLD."buyerDocumentNumberSnapshot" OR
    NEW."buyerTaxRegimeSnapshot" IS DISTINCT FROM OLD."buyerTaxRegimeSnapshot" OR
    NEW."deliveryLatitudeE6" IS DISTINCT FROM OLD."deliveryLatitudeE6" OR
    NEW."deliveryLongitudeE6" IS DISTINCT FROM OLD."deliveryLongitudeE6" OR
    NEW."shippingOriginLocationId" IS DISTINCT FROM OLD."shippingOriginLocationId" OR
    NEW."shippingOriginMunicipalityCode" IS DISTINCT FROM OLD."shippingOriginMunicipalityCode" OR
    NEW."shippingCredentialId" IS DISTINCT FROM OLD."shippingCredentialId" OR
    NEW."shippingCredentialVersion" IS DISTINCT FROM OLD."shippingCredentialVersion"
  ) THEN
    RAISE EXCEPTION 'Order fiscal and delivery coordinates are immutable' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;
