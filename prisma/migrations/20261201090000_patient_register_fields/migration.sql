-- Register fields captured at the front desk (typed or by voice).
ALTER TABLE "Patient" ADD COLUMN "heightCm" REAL;
ALTER TABLE "Patient" ADD COLUMN "weightKg" REAL;
ALTER TABLE "Patient" ADD COLUMN "visitType" TEXT NOT NULL DEFAULT 'NEW';
ALTER TABLE "Patient" ADD COLUMN "nextFollowUpDate" TEXT;
