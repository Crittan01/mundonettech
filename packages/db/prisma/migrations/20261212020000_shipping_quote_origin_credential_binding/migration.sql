ALTER TABLE "Order"
  ADD COLUMN "shippingOriginLocationId" UUID,
  ADD COLUMN "shippingCredentialId" UUID,
  ADD CONSTRAINT "Order_shippingOriginLocationId_fkey"
    FOREIGN KEY ("shippingOriginLocationId") REFERENCES "StockLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "Order_shippingCredentialId_fkey"
    FOREIGN KEY ("shippingCredentialId") REFERENCES "IntegrationCredential"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "Order_shippingOriginLocationId_idx" ON "Order" ("shippingOriginLocationId");
CREATE INDEX "Order_shippingCredentialId_idx" ON "Order" ("shippingCredentialId");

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
    NEW."shippingCredentialId" IS DISTINCT FROM OLD."shippingCredentialId"
  ) THEN
    RAISE EXCEPTION 'Order fiscal and delivery coordinates are immutable' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;
