CREATE TYPE "MediaDisplayFit" AS ENUM ('CONTAIN', 'COVER');

ALTER TABLE "ProductMedia"
  ADD COLUMN "displayFit" "MediaDisplayFit" NOT NULL DEFAULT 'CONTAIN',
  ADD COLUMN "displayScale" INTEGER NOT NULL DEFAULT 100;

ALTER TABLE "ProductMedia" ADD CONSTRAINT "ProductMedia_display_scale_valid" CHECK (
  "displayScale" >= 70 AND "displayScale" <= 150
);
