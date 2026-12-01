import { execSync } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { startGeminiMock } from "./gemini-mock";

const env = { ...process.env, DATABASE_URL: "file:./e2e.db" };

/**
 * Fresh e2e database: schema + office demo seed. Then, so the journey works at any hour of any day,
 * Dr. Arjun is made available all day today with an empty schedule.
 */
export default async function globalSetup() {
  // A fake Gemini for the Smart voice test (the app is pointed at it with GEMINI_API_BASE).
  const gemini = await startGeminiMock();
  for (const suffix of ["", "-journal"]) rmSync(path.resolve(__dirname, "../prisma/e2e.db" + suffix), { force: true });
  execSync("npx prisma db push --skip-generate", { stdio: "pipe", env });
  execSync("npx tsx prisma/seed.ts", { stdio: "pipe", env });

  const db = new PrismaClient({ datasourceUrl: "file:./e2e.db" });
  try {
    const arjun = await db.doctorProfile.findFirstOrThrow({ where: { user: { email: "dr.arjun@sanjeevani.test" } } });
    const dow = new Date(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()) + "T00:00:00Z").getUTCDay();
    await db.doctorAvailability.deleteMany({ where: { doctorId: arjun.id, dayOfWeek: dow } });
    await db.doctorAvailability.create({ data: { clinicId: arjun.clinicId, doctorId: arjun.id, dayOfWeek: dow, startTime: "00:00", endTime: "23:59" } });
    await db.doctorLeave.deleteMany({ where: { doctorId: arjun.id } });
    // Clear Dr. Arjun's queue for today so "Call next" picks the e2e patient.
    const start = new Date(new Date().setUTCHours(0, 0, 0, 0) - 6 * 3600_000);
    const todays = await db.appointment.findMany({ where: { doctorId: arjun.id, startsAt: { gte: start } }, select: { id: true } });
    const ids = todays.map((t) => t.id);
    await db.queueEntry.deleteMany({ where: { appointmentId: { in: ids } } });
    await db.appointment.updateMany({ where: { id: { in: ids }, status: { in: ["WAITING", "CHECKED_IN", "IN_CONSULTATION"] } }, data: { status: "CANCELLED", slotKey: null } });
  } finally {
    await db.$disconnect();
  }
  return () => new Promise<void>((resolve) => gemini.close(() => resolve()));
}
