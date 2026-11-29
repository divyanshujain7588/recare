-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Clinic" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "addressLine" TEXT,
    "city" TEXT,
    "state" TEXT,
    "pincode" TEXT,
    "gstin" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "openingTime" TEXT NOT NULL DEFAULT '09:00',
    "closingTime" TEXT NOT NULL DEFAULT '20:00',
    "patientSeq" INTEGER NOT NULL DEFAULT 0,
    "invoiceSeq" INTEGER NOT NULL DEFAULT 0,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "plan" TEXT NOT NULL DEFAULT 'BASIC',
    "notifyAppointments" BOOLEAN NOT NULL DEFAULT true,
    "notifyPrescriptions" BOOLEAN NOT NULL DEFAULT true,
    "notifyBilling" BOOLEAN NOT NULL DEFAULT true,
    "appointmentReminders" BOOLEAN NOT NULL DEFAULT true,
    "reminderHoursBefore" INTEGER NOT NULL DEFAULT 24,
    "medicineReminders" BOOLEAN NOT NULL DEFAULT true,
    "followUpReminders" BOOLEAN NOT NULL DEFAULT true,
    "feedbackRequests" BOOLEAN NOT NULL DEFAULT true,
    "emergencyMessage" TEXT NOT NULL DEFAULT 'This is not an emergency service. In an emergency, call 112 or go to the nearest hospital immediately.',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_Clinic" ("addressLine", "appointmentReminders", "city", "closingTime", "code", "createdAt", "email", "emergencyMessage", "feedbackRequests", "followUpReminders", "gstin", "id", "invoiceSeq", "isDemo", "medicineReminders", "name", "notifyAppointments", "notifyBilling", "notifyPrescriptions", "openingTime", "patientSeq", "phone", "pincode", "reminderHoursBefore", "state", "timezone", "updatedAt") SELECT "addressLine", "appointmentReminders", "city", "closingTime", "code", "createdAt", "email", "emergencyMessage", "feedbackRequests", "followUpReminders", "gstin", "id", "invoiceSeq", "isDemo", "medicineReminders", "name", "notifyAppointments", "notifyBilling", "notifyPrescriptions", "openingTime", "patientSeq", "phone", "pincode", "reminderHoursBefore", "state", "timezone", "updatedAt" FROM "Clinic";
DROP TABLE "Clinic";
ALTER TABLE "new_Clinic" RENAME TO "Clinic";
CREATE UNIQUE INDEX "Clinic_code_key" ON "Clinic"("code");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

