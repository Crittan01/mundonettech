ALTER TABLE "StoreSettings"
  ADD COLUMN "shippingConfig" JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE "StoreSettings"
  ADD CONSTRAINT "StoreSettings_shippingConfig_object"
    CHECK (jsonb_typeof("shippingConfig") = 'object');

ALTER TABLE "Order"
  ADD COLUMN "shippingCarrierCode" VARCHAR(60),
  ADD COLUMN "shippingCarrierName" VARCHAR(120),
  ADD COLUMN "shippingCarrierId" VARCHAR(30),
  ADD COLUMN "shippingEstimatedDays" INTEGER,
  ADD COLUMN "shippingQuoteId" VARCHAR(80);

ALTER TABLE "Order"
  ADD CONSTRAINT "Order_shippingEstimatedDays_range"
    CHECK ("shippingEstimatedDays" IS NULL OR ("shippingEstimatedDays" >= 0 AND "shippingEstimatedDays" <= 60));

ALTER TABLE "Shipment"
  ADD COLUMN "requestedCarrierId" VARCHAR(30),
  ADD COLUMN "requestedCarrierName" VARCHAR(120);

