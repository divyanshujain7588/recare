import { z } from "zod";
import { isValidDateKey } from "@/lib/time";

const trimmed = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

export const dateKey = z.string().refine(isValidDateKey, { error: "Enter a valid date" });
export const timeKey = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, { error: "Enter a valid time (HH:mm)" });
export const id = z.string().trim().min(1).max(64);

export const mobile = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, "").replace(/^(\+91|91|0)(?=\d{10}$)/, ""))
  .pipe(z.string().regex(/^[6-9]\d{9}$/, { error: "Enter a valid 10-digit Indian mobile number" }));

export const loginSchema = z.object({
  email: z.email({ error: "Enter a valid email" }).trim().toLowerCase().max(160),
  password: z.string().min(1, { error: "Enter your password" }).max(200),
});

export const patientSchema = z
  .object({
    fullName: trimmed(120).min(2, { error: "Enter the patient's full name" }),
    gender: z.enum(["MALE", "FEMALE", "OTHER"], { error: "Select a gender" }),
    ageMode: z.enum(["dob", "age"]),
    dateOfBirth: z.string().optional(),
    ageYears: z.coerce.number().int().optional(),
    mobile,
    email: z
      .union([z.literal(""), z.email({ error: "Enter a valid email" })])
      .optional()
      .transform((v) => (v ? v.toLowerCase() : undefined)),
    address: optionalText(300),
    whatsappConsent: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (v.ageMode === "dob") {
      if (!v.dateOfBirth || !isValidDateKey(v.dateOfBirth)) {
        ctx.addIssue({ code: "custom", path: ["dateOfBirth"], message: "Enter a valid date of birth" });
      } else if (new Date(v.dateOfBirth) > new Date()) {
        ctx.addIssue({ code: "custom", path: ["dateOfBirth"], message: "Date of birth cannot be in the future" });
      } else if (new Date(v.dateOfBirth).getUTCFullYear() < 1900) {
        ctx.addIssue({ code: "custom", path: ["dateOfBirth"], message: "Enter a valid date of birth" });
      }
    } else if (v.ageYears == null || Number.isNaN(v.ageYears) || v.ageYears < 0 || v.ageYears > 120) {
      ctx.addIssue({ code: "custom", path: ["ageYears"], message: "Enter an age between 0 and 120" });
    }
  });
export type PatientInput = z.input<typeof patientSchema>;

export const patientFilterSchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  gender: z.enum(["MALE", "FEMALE", "OTHER"]).optional().catch(undefined),
  consent: z.enum(["yes", "no"]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).optional().catch(1),
});

export const appointmentCreateSchema = z.object({
  patientId: id,
  doctorId: id,
  date: dateKey,
  time: timeKey,
  type: z.enum(["IN_PERSON", "ONLINE"]),
  reason: optionalText(300),
});
export type AppointmentCreateInput = z.input<typeof appointmentCreateSchema>;

export const appointmentRescheduleSchema = z.object({
  appointmentId: id,
  date: dateKey,
  time: timeKey,
});

export const appointmentCancelSchema = z.object({
  appointmentId: id,
  reason: optionalText(300),
});

export const slotQuerySchema = z.object({
  doctorId: id,
  date: dateKey,
  excludeAppointmentId: id.optional(),
});

export const checkInSchema = z.object({ appointmentId: id });

export const walkInSchema = z.object({
  patientId: id,
  doctorId: id,
  reason: optionalText(300),
});

export const queueUpdateSchema = z.object({
  entryId: id,
  action: z.enum(["start", "complete", "skip", "requeue", "remove"]),
});

export const callNextSchema = z.object({ doctorId: id });

export const clinicProfileSchema = z
  .object({
    name: trimmed(120).min(2, { error: "Enter the clinic name" }),
    phone: mobile,
    email: z
      .union([z.literal(""), z.email({ error: "Enter a valid email" })])
      .optional()
      .transform((v) => v || undefined),
    addressLine: optionalText(200),
    city: optionalText(80),
    state: optionalText(80),
    pincode: z
      .string()
      .trim()
      .regex(/^(\d{6})?$/, { error: "Enter a 6-digit PIN code" })
      .optional()
      .transform((v) => v || undefined),
    gstin: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^([0-9A-Z]{15})?$/, { error: "GSTIN must be 15 characters" })
      .optional()
      .transform((v) => v || undefined),
    openingTime: timeKey,
    closingTime: timeKey,
  })
  .refine((v) => v.openingTime < v.closingTime, {
    path: ["closingTime"],
    error: "Closing time must be after opening time",
  });

export const staffCreateSchema = z
  .object({
    name: trimmed(120).min(2, { error: "Enter the staff member's name" }),
    email: z.email({ error: "Enter a valid email" }).trim().toLowerCase().max(160),
    phone: z
      .string()
      .trim()
      .optional()
      .transform((v) => v || undefined)
      .pipe(mobile.optional()),
    role: z.enum(["CLINIC_ADMIN", "RECEPTIONIST", "DOCTOR"]),
    password: z
      .string()
      .min(8, { error: "Password must be at least 8 characters" })
      .max(100)
      .regex(/[A-Za-z]/, { error: "Password must contain a letter" })
      .regex(/\d/, { error: "Password must contain a number" }),
    specialization: optionalText(80),
    consultationFeeRupees: z.coerce.number().int().min(0).max(100_000).optional(),
    slotDurationMinutes: z.coerce.number().int().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.role === "DOCTOR") {
      if (!v.specialization) ctx.addIssue({ code: "custom", path: ["specialization"], message: "Enter a specialization" });
      if (![10, 15, 20, 30].includes(v.slotDurationMinutes ?? 15))
        ctx.addIssue({ code: "custom", path: ["slotDurationMinutes"], message: "Choose 10, 15, 20 or 30 minutes" });
    }
  });
export type StaffCreateInput = z.input<typeof staffCreateSchema>;

export const staffStatusSchema = z.object({ userId: id, isActive: z.boolean() });

/** Flattens zod issues into { field: firstMessage }. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "form";
    out[key] ??= issue.message;
  }
  return out;
}
