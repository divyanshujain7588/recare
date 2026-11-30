-- Extra features each clinic has switched on (comma-separated). Empty = simple app.
ALTER TABLE "Clinic" ADD COLUMN "enabledFeatures" TEXT NOT NULL DEFAULT '';
