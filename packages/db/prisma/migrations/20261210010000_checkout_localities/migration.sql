ALTER TABLE "Order"
  ADD COLUMN "localityCode" VARCHAR(60),
  ADD COLUMN "localityNameSnapshot" VARCHAR(120);

ALTER TABLE "Address"
  ADD COLUMN "localityCode" VARCHAR(60),
  ADD COLUMN "localityName" VARCHAR(120);
