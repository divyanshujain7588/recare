/**
 * Creates a real clinic (Basic plan) with three logins: Clinic Admin, Reception and Doctor.
 * Idempotent: if the clinic code already exists, nothing is changed.
 *
 * Input comes from environment variables, so passwords never appear in command lines or logs:
 *   CLINIC_SETUP = JSON {
 *     clinic: { name, code, phone, city?, state?, addressLine? },
 *     doctor: { name, email, password, specialization, qualification?, registrationNumber?, feeRupees? },
 *     reception: { name, email, password },
 *     admin: { name, email, password }
 *   }
 * Run (production): as a Cloud Run job with the same image and CLINIC_SETUP from Secret Manager.
 */
import { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { hashPassword } from "../src/lib/auth/password";

const person = z.object({ name: z.string().min(2), email: z.email().toLowerCase(), password: z.string().min(10) });
const setup = z.object({
  clinic: z.object({
    name: z.string().min(2),
    code: z.string().regex(/^[A-Z]{2,5}$/),
    phone: z.string().regex(/^[6-9]\d{9}$/),
    city: z.string().optional(),
    state: z.string().optional(),
    addressLine: z.string().optional(),
  }),
  doctor: person.extend({
    specialization: z.string().min(2),
    qualification: z.string().optional(),
    registrationNumber: z.string().optional(),
    feeRupees: z.number().int().min(0).max(100000).optional(),
  }),
  reception: person,
  admin: person,
});

async function main() {
  const raw = process.env.CLINIC_SETUP;
  if (!raw) throw new Error("CLINIC_SETUP is not set");
  const s = setup.parse(JSON.parse(raw));
  const db = new PrismaClient();
  try {
    const existing = await db.clinic.findUnique({ where: { code: s.clinic.code } });
    if (existing) {
      console.log(`Clinic ${s.clinic.code} already exists (${existing.name}); nothing changed.`);
      return;
    }
    await db.$transaction(async (tx) => {
      const clinic = await tx.clinic.create({
        data: { ...s.clinic, plan: "BASIC", isDemo: false, enabledFeatures: "" },
      });
      const mk = async (p: z.infer<typeof person>, role: "CLINIC_ADMIN" | "RECEPTIONIST" | "DOCTOR") =>
        tx.user.create({ data: { clinicId: clinic.id, name: p.name, email: p.email, role, passwordHash: await hashPassword(p.password) } });
      await mk(s.admin, "CLINIC_ADMIN");
      await mk(s.reception, "RECEPTIONIST");
      const doctorUser = await mk(s.doctor, "DOCTOR");
      const doctor = await tx.doctorProfile.create({
        data: {
          userId: doctorUser.id,
          clinicId: clinic.id,
          specialization: s.doctor.specialization,
          qualification: s.doctor.qualification ?? null,
          registrationNumber: s.doctor.registrationNumber ?? null,
          consultationFee: (s.doctor.feeRupees ?? 500) * 100,
          slotDurationMinutes: 15,
          isAvailableOnline: false,
        },
      });
      // Default hours: Mon–Sat 10:00–14:00 and 17:00–21:00 (the doctor can change them in Availability).
      await tx.doctorAvailability.createMany({
        data: [1, 2, 3, 4, 5, 6].flatMap((dayOfWeek) => [
          { clinicId: clinic.id, doctorId: doctor.id, dayOfWeek, startTime: "10:00", endTime: "14:00" },
          { clinicId: clinic.id, doctorId: doctor.id, dayOfWeek, startTime: "17:00", endTime: "21:00" },
        ]),
      });
    });
    // Emails only: passwords are never printed.
    console.log(`Created clinic ${s.clinic.name} (${s.clinic.code}), Basic plan. Logins: ${s.admin.email}, ${s.reception.email}, ${s.doctor.email}`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((err) => {
  console.error("create-clinic failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
