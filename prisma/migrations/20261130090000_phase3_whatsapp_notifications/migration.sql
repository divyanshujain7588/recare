-- AlterTable
ALTER TABLE "Appointment" ADD COLUMN "patientConfirmedAt" DATETIME;

-- AlterTable
ALTER TABLE "Patient" ADD COLUMN "whatsappOptOutAt" DATETIME;

-- CreateTable
CREATE TABLE "Feedback" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "clinicId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "appointmentId" TEXT,
    "rating" INTEGER NOT NULL,
    "comment" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Feedback_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Feedback_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Feedback_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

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
INSERT INTO "new_Clinic" ("addressLine", "city", "closingTime", "code", "createdAt", "email", "gstin", "id", "invoiceSeq", "name", "openingTime", "patientSeq", "phone", "pincode", "state", "timezone", "updatedAt") SELECT "addressLine", "city", "closingTime", "code", "createdAt", "email", "gstin", "id", "invoiceSeq", "name", "openingTime", "patientSeq", "phone", "pincode", "state", "timezone", "updatedAt" FROM "Clinic";
DROP TABLE "Clinic";
ALTER TABLE "new_Clinic" RENAME TO "Clinic";
CREATE UNIQUE INDEX "Clinic_code_key" ON "Clinic"("code");
CREATE TABLE "new_Notification" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "clinicId" TEXT NOT NULL,
    "patientId" TEXT,
    "userId" TEXT,
    "appointmentId" TEXT,
    "channel" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "templateKey" TEXT,
    "dedupeKey" TEXT,
    "prescriptionId" TEXT,
    "invoiceId" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "providerMessageId" TEXT,
    "scheduledFor" DATETIME,
    "sentAt" DATETIME,
    "readAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Notification_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Notification_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Notification_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Notification" ("appointmentId", "body", "channel", "clinicId", "createdAt", "id", "patientId", "readAt", "scheduledFor", "sentAt", "status", "title", "type", "userId") SELECT "appointmentId", "body", "channel", "clinicId", "createdAt", "id", "patientId", "readAt", "scheduledFor", "sentAt", "status", "title", "type", "userId" FROM "Notification";
DROP TABLE "Notification";
ALTER TABLE "new_Notification" RENAME TO "Notification";
CREATE UNIQUE INDEX "Notification_dedupeKey_key" ON "Notification"("dedupeKey");
CREATE INDEX "Notification_clinicId_status_idx" ON "Notification"("clinicId", "status");
CREATE INDEX "Notification_userId_readAt_idx" ON "Notification"("userId", "readAt");
CREATE TABLE "new_WhatsAppConversation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "clinicId" TEXT NOT NULL,
    "patientId" TEXT,
    "waPhone" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'BOT',
    "assignedToId" TEXT,
    "botState" TEXT,
    "clinicalTopic" BOOLEAN NOT NULL DEFAULT false,
    "escalatedToId" TEXT,
    "escalatedAt" DATETIME,
    "resolvedAt" DATETIME,
    "staffLastReadAt" DATETIME,
    "doctorLastReadAt" DATETIME,
    "lastMessageAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "WhatsAppConversation_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "WhatsAppConversation_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "WhatsAppConversation_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "WhatsAppConversation_escalatedToId_fkey" FOREIGN KEY ("escalatedToId") REFERENCES "DoctorProfile" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_WhatsAppConversation" ("assignedToId", "clinicId", "createdAt", "id", "lastMessageAt", "patientId", "status", "updatedAt", "waPhone") SELECT "assignedToId", "clinicId", "createdAt", "id", "lastMessageAt", "patientId", "status", "updatedAt", "waPhone" FROM "WhatsAppConversation";
DROP TABLE "WhatsAppConversation";
ALTER TABLE "new_WhatsAppConversation" RENAME TO "WhatsAppConversation";
-- Data step: CLOSED is now RESOLVED.
UPDATE "WhatsAppConversation" SET "status" = 'RESOLVED' WHERE "status" = 'CLOSED';
CREATE INDEX "WhatsAppConversation_clinicId_status_lastMessageAt_idx" ON "WhatsAppConversation"("clinicId", "status", "lastMessageAt");
CREATE UNIQUE INDEX "WhatsAppConversation_clinicId_waPhone_key" ON "WhatsAppConversation"("clinicId", "waPhone");
CREATE TABLE "new_WhatsAppMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "clinicId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "sender" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "templateName" TEXT,
    "buttons" TEXT,
    "buttonId" TEXT,
    "attachmentType" TEXT,
    "attachmentId" TEXT,
    "confidential" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "sentById" TEXT,
    "notificationId" TEXT,
    "deliveredAt" DATETIME,
    "readAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WhatsAppMessage_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "WhatsAppMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "WhatsAppConversation" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "WhatsAppMessage_sentById_fkey" FOREIGN KEY ("sentById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_WhatsAppMessage" ("body", "clinicId", "conversationId", "createdAt", "direction", "id", "sender", "sentById", "status", "templateName") SELECT "body", "clinicId", "conversationId", "createdAt", "direction", "id", "sender", "sentById", "status", "templateName" FROM "WhatsAppMessage";
DROP TABLE "WhatsAppMessage";
ALTER TABLE "new_WhatsAppMessage" RENAME TO "WhatsAppMessage";
CREATE INDEX "WhatsAppMessage_conversationId_createdAt_idx" ON "WhatsAppMessage"("conversationId", "createdAt");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "Feedback_clinicId_createdAt_idx" ON "Feedback"("clinicId", "createdAt");

