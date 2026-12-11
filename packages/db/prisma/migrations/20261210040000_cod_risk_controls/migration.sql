CREATE TYPE "CodRiskStatus" AS ENUM ('APPROVED', 'PENDING_REVIEW', 'REJECTED');
CREATE TYPE "CodRiskReason" AS ENUM ('NONE', 'HIGH_VALUE', 'NEGATIVE_HISTORY', 'LEGACY');

ALTER TABLE "Order"
  ADD COLUMN "shippingCodEligible" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "codRiskStatus" "CodRiskStatus",
  ADD COLUMN "codRiskReason" "CodRiskReason",
  ADD COLUMN "codOpenOrderCount" INTEGER,
  ADD COLUMN "codSuccessfulOrderCount" INTEGER,
  ADD COLUMN "codNegativeOrderCount" INTEGER,
  ADD COLUMN "codEmailHash" BYTEA,
  ADD COLUMN "codPhoneHash" BYTEA,
  ADD COLUMN "codDocumentHash" BYTEA,
  ADD COLUMN "codRiskReviewedByAdminUserId" UUID,
  ADD COLUMN "codRiskReviewedAt" TIMESTAMPTZ(6),
  ADD CONSTRAINT "Order_codRiskReviewedByAdminUserId_fkey"
    FOREIGN KEY ("codRiskReviewedByAdminUserId") REFERENCES "AdminUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "Order_cod_risk_payload_valid" CHECK (
    (
      "codRiskStatus" IS NULL
      AND "codRiskReason" IS NULL
      AND "codOpenOrderCount" IS NULL
      AND "codSuccessfulOrderCount" IS NULL
      AND "codNegativeOrderCount" IS NULL
      AND "codEmailHash" IS NULL
      AND "codPhoneHash" IS NULL
      AND "codDocumentHash" IS NULL
      AND "codRiskReviewedByAdminUserId" IS NULL
      AND "codRiskReviewedAt" IS NULL
    ) OR (
      "codRiskStatus" IS NOT NULL
      AND "codRiskReason" IS NOT NULL
      AND "codOpenOrderCount" >= 0
      AND "codSuccessfulOrderCount" >= 0
      AND "codNegativeOrderCount" >= 0
      AND ("codRiskReviewedByAdminUserId" IS NULL) = ("codRiskReviewedAt" IS NULL)
      AND ("codRiskStatus" <> 'PENDING_REVIEW' OR "codRiskReviewedAt" IS NULL)
      AND ("codRiskStatus" <> 'REJECTED' OR "codRiskReviewedAt" IS NOT NULL)
      AND (
        "codRiskReason" = 'LEGACY'
        OR "anonymizedAt" IS NOT NULL
        OR (
          octet_length("codEmailHash") = 32
          AND octet_length("codPhoneHash") = 32
          AND ("codDocumentHash" IS NULL OR octet_length("codDocumentHash") = 32)
        )
      )
    )
  );

CREATE INDEX "Order_cod_email_open_idx"
  ON "Order" ("codEmailHash", "codRiskStatus", "orderStatus", "reservationExpiresAt");
CREATE INDEX "Order_cod_phone_open_idx"
  ON "Order" ("codPhoneHash", "codRiskStatus", "orderStatus", "reservationExpiresAt");
CREATE INDEX "Order_cod_document_open_idx"
  ON "Order" ("codDocumentHash", "codRiskStatus", "orderStatus", "reservationExpiresAt");
CREATE INDEX "Order_codRiskReviewedByAdminUserId_idx" ON "Order" ("codRiskReviewedByAdminUserId");

UPDATE "Order" AS "order"
SET
  "codRiskStatus" = CASE WHEN EXISTS (
    SELECT 1 FROM "OrderFulfillment" fulfillment
    WHERE fulfillment."orderId" = "order"."id"
      AND fulfillment."status" NOT IN ('PENDING', 'CANCELLED')
  ) OR EXISTS (
    SELECT 1 FROM "Shipment" shipment
    WHERE shipment."orderId" = "order"."id"
      AND shipment."status" NOT IN ('PENDING', 'CANCELLED')
  ) THEN 'APPROVED' ELSE 'PENDING_REVIEW' END::"CodRiskStatus",
  "codRiskReason" = 'LEGACY',
  "codOpenOrderCount" = 0,
  "codSuccessfulOrderCount" = 0,
  "codNegativeOrderCount" = 0
WHERE "order"."orderStatus" = 'CONFIRMED'
  AND "order"."paymentStatus" IN ('UNPAID', 'PARTIALLY_PAID')
  AND (
    "order"."reservationExpiresAt" > CURRENT_TIMESTAMP
    OR EXISTS (
      SELECT 1 FROM "OrderFulfillment" fulfillment
      WHERE fulfillment."orderId" = "order"."id"
        AND fulfillment."status" NOT IN ('PENDING', 'CANCELLED')
    )
    OR EXISTS (
      SELECT 1 FROM "Shipment" shipment
      WHERE shipment."orderId" = "order"."id"
        AND shipment."status" NOT IN ('PENDING', 'CANCELLED')
    )
  )
  AND EXISTS (
    SELECT 1 FROM "PaymentAttempt" attempt
    WHERE attempt."orderId" = "order"."id"
      AND attempt."provider" = 'COD'
      AND attempt."status" IN ('PENDING', 'PROCESSING', 'AUTHORIZED')
  );
