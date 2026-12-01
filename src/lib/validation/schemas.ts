import { z } from "zod";
import { isValidDateKey, toDateKey } from "@/lib/time";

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

/** Optional number field: "" / undefined → undefined, otherwise a number within the range (decimals allowed). */
function optionalMeasure(min: number, max: number, message: string) {
  return z
    .union([z.literal(""), z.number(), z.string(), z.null()])
    .optional()
    .transform((v) => (v === null ? null : v === "" || v === undefined ? undefined : Number(v)))
    .refine((v) => v == null || (Number.isFinite(v) && v >= min && v <= max), { error: message });
}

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
    // Optional register fields (front desk). Empty inputs arrive as "" or undefined.
    heightCm: optionalMeasure(30, 250, "Height should be 30–250 cm"),
    weightKg: optionalMeasure(1, 300, "Weight should be 1–300 kg"),
    visitType: z.enum(["NEW", "REPEAT"]).optional(),
    // null clears a saved value (edit form); "" / undefined leaves it as it is.
    nextFollowUpDate: z
      .union([z.literal(""), z.string(), z.null()])
      .optional()
      .transform((v) => (v === null ? null : v ? v : undefined))
      .refine((v) => v == null || isValidDateKey(v), { error: "Enter a valid follow-up date" }),
  })
  .superRefine((v, ctx) => {
    if (v.nextFollowUpDate && v.nextFollowUpDate < toDateKey()) {
      ctx.addIssue({ code: "custom", path: ["nextFollowUpDate"], message: "Follow-up date must be today or later" });
    }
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

export const meetingLink = z
  .string()
  .trim()
  .max(500)
  .optional()
  .transform((v) => v || undefined)
  .pipe(z.url({ protocol: /^https?$/, error: "Enter a full link starting with https://" }).optional());

export const appointmentCreateSchema = z
  .object({
    patientId: id,
    doctorId: id,
    date: dateKey,
    time: timeKey,
    type: z.enum(["IN_PERSON", "ONLINE"]),
    onlineMode: z.enum(["AUDIO", "VIDEO", "CHAT"]).optional(),
    meetingLink,
    reason: optionalText(300),
    followUpOfId: id.optional(),
  })
  .superRefine((v, ctx) => {
    if (v.type === "ONLINE" && !v.onlineMode) {
      ctx.addIssue({ code: "custom", path: ["onlineMode"], message: "Choose audio, video or chat" });
    }
  });
export type AppointmentCreateInput = z.input<typeof appointmentCreateSchema>;

export const appointmentRescheduleSchema = z.object({
  appointmentId: id,
  date: dateKey,
  time: timeKey,
});

export const appointmentIdSchema = z.object({ appointmentId: id });

export const meetingLinkSchema = z.object({ appointmentId: id, meetingLink });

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

// ─── Phase 2: availability ──────────────────────────────────────────────

const dayScheduleSchema = z
  .object({
    dayOfWeek: z.number().int().min(0).max(6),
    working: z.boolean(),
    startTime: timeKey,
    endTime: timeKey,
    breakStart: timeKey.nullable(),
    breakEnd: timeKey.nullable(),
  })
  .superRefine((d, ctx) => {
    if (!d.working) return;
    if (d.startTime >= d.endTime) ctx.addIssue({ code: "custom", path: ["endTime"], message: "End time must be after start time" });
    if ((d.breakStart && !d.breakEnd) || (!d.breakStart && d.breakEnd)) {
      ctx.addIssue({ code: "custom", path: ["breakEnd"], message: "Enter both break start and end" });
    } else if (d.breakStart && d.breakEnd) {
      if (d.breakStart >= d.breakEnd) ctx.addIssue({ code: "custom", path: ["breakEnd"], message: "Break must end after it starts" });
      else if (d.breakStart <= d.startTime || d.breakEnd >= d.endTime)
        ctx.addIssue({ code: "custom", path: ["breakStart"], message: "Break must be inside working hours" });
    }
  });

export const availabilitySchema = z.object({
  doctorId: id.optional(),
  slotDurationMinutes: z.coerce
    .number()
    .int()
    .refine((v) => [10, 15, 20, 30].includes(v), { error: "Choose 10, 15, 20 or 30 minutes" }),
  isAvailableOnline: z.boolean(),
  days: z.array(dayScheduleSchema).length(7),
});
export type AvailabilityInput = z.input<typeof availabilitySchema>;

export const leaveCreateSchema = z.object({ doctorId: id.optional(), date: dateKey, reason: optionalText(200) });
export const leaveDeleteSchema = z.object({ leaveId: id });

// ─── Phase 2: consultation ──────────────────────────────────────────────

const optionalNumber = (min: number, max: number, label: string) =>
  z
    .union([z.literal(""), z.null(), z.coerce.number({ error: `Enter a valid ${label}` })])
    .optional()
    .transform((v) => (v === "" || v == null ? undefined : v))
    .pipe(
      z
        .number({ error: `Enter a valid ${label}` })
        .min(min, { error: `${label} must be between ${min} and ${max}` })
        .max(max, { error: `${label} must be between ${min} and ${max}` })
        .optional(),
    );

const optionalDateKey = z
  .string()
  .optional()
  .transform((v) => v || undefined)
  .pipe(dateKey.optional());

export const consultationSchema = z.object({
  appointmentId: id,
  chiefComplaint: optionalText(500),
  symptoms: optionalText(2000),
  bloodPressure: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || undefined)
    .pipe(z.string().regex(/^\d{2,3}\/\d{2,3}$/, { error: "Use systolic/diastolic, e.g. 120/80" }).optional()),
  temperatureC: optionalNumber(30, 45, "Temperature"),
  pulse: optionalNumber(20, 250, "Pulse"),
  weightKg: optionalNumber(0.5, 350, "Weight"),
  diagnosis: optionalText(2000),
  clinicalNotes: optionalText(5000),
  followUpDate: optionalDateKey,
});
export type ConsultationInput = z.input<typeof consultationSchema>;

export const medicalHistorySchema = z.object({
  patientId: id,
  allergies: optionalText(1000),
  chronicConditions: optionalText(1000),
  currentMedications: optionalText(1000),
  pastSurgeries: optionalText(1000),
  familyHistory: optionalText(1000),
  notes: optionalText(2000),
});
export type MedicalHistoryInput = z.input<typeof medicalHistorySchema>;

// ─── Phase 2: prescriptions ─────────────────────────────────────────────

export const prescriptionItemSchema = z.object({
  medicineName: trimmed(120).min(1, { error: "Enter the medicine name" }),
  dosage: trimmed(60).min(1, { error: "Enter the dosage" }),
  frequency: trimmed(60).min(1, { error: "Enter the frequency" }),
  durationDays: z.coerce
    .number({ error: "Enter days" })
    .int({ error: "Whole days only" })
    .min(1, { error: "At least 1 day" })
    .max(365, { error: "At most 365 days" }),
  timing: optionalText(60),
  instructions: optionalText(300),
});

export const prescriptionDraftSchema = z.object({
  appointmentId: id,
  items: z.array(prescriptionItemSchema).min(1, { error: "Add at least one medicine" }).max(30),
  advice: optionalText(2000),
  followUpDate: optionalDateKey,
  followUpNotes: optionalText(500),
});
export type PrescriptionDraftInput = z.input<typeof prescriptionDraftSchema>;

export const prescriptionIdSchema = z.object({ prescriptionId: id });

// ─── Phase 2: billing ───────────────────────────────────────────────────

const rupees = (label: string) =>
  z.coerce
    .number({ error: `Enter a valid ${label}` })
    .min(0, { error: `The ${label} cannot be negative` })
    .max(10_000_000, { error: `The ${label} is too large` })
    .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, { error: "Use at most 2 decimal places" });

export const invoiceCreateSchema = z.object({
  appointmentId: id,
  items: z
    .array(
      z.object({
        kind: z.enum(["CONSULTATION", "PROCEDURE", "MEDICINE", "OTHER"]),
        description: trimmed(160).min(1, { error: "Enter a description" }),
        quantity: z.coerce.number().int({ error: "Whole numbers only" }).min(1, { error: "At least 1" }).max(1000),
        unitPriceRupees: rupees("price"),
      }),
    )
    .min(1, { error: "Add at least one line item" })
    .max(30),
  discountRupees: rupees("discount").default(0),
  notes: optionalText(500),
});
export type InvoiceCreateInput = z.input<typeof invoiceCreateSchema>;

export const paymentCreateSchema = z.object({
  invoiceId: id,
  amountRupees: rupees("amount").refine((v) => v > 0, { error: "Amount must be more than zero" }),
  method: z.enum(["CASH", "UPI", "CARD"], { error: "Choose cash, UPI or card" }),
  reference: optionalText(100),
});

export const paymentReverseSchema = z.object({
  paymentId: id,
  reason: trimmed(300).min(3, { error: "Enter a reason for the reversal" }),
});

export const invoiceFilterSchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  status: z.enum(["UNPAID", "PARTIALLY_PAID", "PAID", "CANCELLED"]).optional().catch(undefined),
  from: dateKey.optional().catch(undefined),
  to: dateKey.optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).optional().catch(1),
});

/** Flattens zod issues into { field: firstMessage }. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "form";
    out[key] ??= issue.message;
  }
  return out;
}
