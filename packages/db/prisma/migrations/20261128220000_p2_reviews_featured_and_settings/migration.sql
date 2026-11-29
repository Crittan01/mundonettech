ALTER TABLE "Review"
  ADD COLUMN "featured" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "Review"
  ADD CONSTRAINT "Review_featured_requires_published"
    CHECK (NOT "featured" OR "status" = 'PUBLISHED'::"ReviewStatus");

CREATE INDEX "Review_status_featured_rating_createdAt_idx"
  ON "Review"("status", "featured", "rating", "createdAt");

ALTER TABLE "StoreSettings"
  ADD COLUMN "codEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "whatsappE164" VARCHAR(16);

ALTER TABLE "StoreSettings"
  ADD CONSTRAINT "StoreSettings_whatsappE164_valid"
    CHECK ("whatsappE164" IS NULL OR "whatsappE164" ~ '^\+[1-9][0-9]{7,14}$');
