import { db } from "@/lib/db";
import { hashPassword } from "@/lib/auth/password";
import { conflict, isUniqueViolation, notFound } from "@/lib/errors";
import { clinicProfileSchema, staffCreateSchema, staffStatusSchema } from "@/lib/validation/schemas";
import { assertCan, audit, type ActorContext } from "./context";
import { assertDoctorSlot } from "./plan";
import { z } from "zod";
import { FEATURE_KEYS, hasFeature, type Feature } from "@/lib/plans";

/** Default weekly schedule for a newly added doctor: Mon–Sat, 10:00–13:00 and 17:00–20:00. */
export const DEFAULT_DOCTOR_WINDOWS = [
  { startTime: "10:00", endTime: "13:00" },
  { startTime: "17:00", endTime: "20:00" },
];

export async function getClinicProfile(actor: ActorContext) {
  assertCan(actor, "settings.view");
  const clinic = await db.clinic.findUnique({
    where: { id: actor.clinicId },
    select: {
      id: true,
      name: true,
      code: true,
      phone: true,
      email: true,
      addressLine: true,
      city: true,
      state: true,
      pincode: true,
      gstin: true,
      timezone: true,
      openingTime: true,
      closingTime: true,
    },
  });
  if (!clinic) throw notFound("Clinic");
  return clinic;
}

export async function updateClinicProfile(actor: ActorContext, raw: unknown) {
  assertCan(actor, "settings.manage");
  const input = clinicProfileSchema.parse(raw);
  return db.$transaction(async (tx) => {
    const clinic = await tx.clinic.update({
      where: { id: actor.clinicId },
      data: {
        name: input.name,
        phone: input.phone,
        email: input.email ?? null,
        addressLine: input.addressLine ?? null,
        city: input.city ?? null,
        state: input.state ?? null,
        pincode: input.pincode ?? null,
        gstin: input.gstin ?? null,
        openingTime: input.openingTime,
        closingTime: input.closingTime,
      },
      select: { id: true, name: true },
    });
    await audit(tx, actor, "clinic.update", "Clinic", clinic.id);
    return clinic;
  });
}

export async function listStaff(actor: ActorContext) {
  assertCan(actor, "staff.view");
  return db.user.findMany({
    where: { clinicId: actor.clinicId },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      role: true,
      isActive: true,
      lastLoginAt: true,
      createdAt: true,
      doctorProfile: { select: { specialization: true, consultationFee: true, slotDurationMinutes: true } },
    },
    orderBy: [{ isActive: "desc" }, { role: "asc" }, { name: "asc" }],
  });
}

export async function createStaff(actor: ActorContext, raw: unknown) {
  assertCan(actor, "staff.manage");
  const input = staffCreateSchema.parse(raw);
  if (input.role === "DOCTOR") await assertDoctorSlot(actor.clinicId);
  const passwordHash = await hashPassword(input.password);
  try {
    return await db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          clinicId: actor.clinicId,
          name: input.name,
          email: input.email,
          phone: input.phone ?? null,
          role: input.role,
          passwordHash,
        },
        select: { id: true, name: true, role: true },
      });
      if (input.role === "DOCTOR") {
        const profile = await tx.doctorProfile.create({
          data: {
            userId: user.id,
            clinicId: actor.clinicId,
            specialization: input.specialization!,
            consultationFee: (input.consultationFeeRupees ?? 500) * 100,
            slotDurationMinutes: input.slotDurationMinutes ?? 15,
          },
          select: { id: true },
        });
        await tx.doctorAvailability.createMany({
          data: [1, 2, 3, 4, 5, 6].flatMap((dayOfWeek) =>
            DEFAULT_DOCTOR_WINDOWS.map((w) => ({ clinicId: actor.clinicId, doctorId: profile.id, dayOfWeek, ...w })),
          ),
        });
      }
      await audit(tx, actor, "staff.create", "User", user.id, { role: user.role });
      return user;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict("A user with this email already exists.");
    throw err;
  }
}

export async function setStaffActive(actor: ActorContext, raw: unknown) {
  assertCan(actor, "staff.manage");
  const input = staffStatusSchema.parse(raw);
  if (input.userId === actor.userId) throw conflict("You cannot deactivate your own account.");
  const user = await db.user.findFirst({
    where: { id: input.userId, clinicId: actor.clinicId },
    select: { id: true, role: true, isActive: true },
  });
  if (!user) throw notFound("Staff member");
  if (input.isActive && !user.isActive && user.role === "DOCTOR") await assertDoctorSlot(actor.clinicId);
  if (!input.isActive && user.role === "CLINIC_ADMIN") {
    const otherAdmins = await db.user.count({
      where: { clinicId: actor.clinicId, role: "CLINIC_ADMIN", isActive: true, id: { not: user.id } },
    });
    if (otherAdmins === 0) throw conflict("The clinic must keep at least one active admin.");
  }
  return db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { isActive: input.isActive } });
    // Deactivation signs the user out everywhere.
    if (!input.isActive) await tx.session.deleteMany({ where: { userId: user.id } });
    await audit(tx, actor, input.isActive ? "staff.activate" : "staff.deactivate", "User", user.id);
    return { id: user.id, isActive: input.isActive };
  });
}

/**
 * Extra features (Settings › Clinic profile). Off by default so small clinics get a simple app.
 * Only features the clinic's plan includes can be switched on.
 */
export async function setEnabledFeatures(actor: ActorContext, raw: unknown) {
  assertCan(actor, "settings.manage");
  const requested = z.array(z.enum(FEATURE_KEYS as [Feature, ...Feature[]])).max(FEATURE_KEYS.length).parse(raw);
  return db.$transaction(async (tx) => {
    const clinic = await tx.clinic.findUniqueOrThrow({ where: { id: actor.clinicId }, select: { plan: true } });
    const allowed = [...new Set(requested)].filter((f) => hasFeature(clinic.plan, f));
    await tx.clinic.update({ where: { id: actor.clinicId }, data: { enabledFeatures: allowed.join(",") } });
    await audit(tx, actor, "clinic.features", "Clinic", actor.clinicId, { enabled: allowed });
    return { enabled: allowed };
  });
}
