/**
 * Office demo seed. Every clinic, person, phone number and email here is fictional.
 * Re-running it wipes and recreates all data with dates relative to "today":
 *
 *   npm run demo:reset      (or: npm run db:seed)
 *
 * Shape: 1 clinic · 1 admin · 2 receptionists · 3 doctors · 30 patients · 40 appointments,
 * completed consultations, prescriptions (one corrected), invoices and payments, WhatsApp conversations
 * (a bot booking, a chat waiting for reception, a medical question escalated to a doctor, an opted-out patient),
 * notifications and feedback.
 */
import { PrismaClient, type AppointmentStatus, type Gender, type Patient } from "@prisma/client";
import { hashPassword } from "../src/lib/auth/password";
import { generateSlotTimes, slotKeyFor } from "../src/lib/scheduling";
import { addDays, clinicDateTime, dayOfWeek, formatDateKey, formatDateTime, toDateKey } from "../src/lib/time";

const db = new PrismaClient();
export const DEMO_PASSWORD = "Clinic@123";

// Deterministic PRNG so every reset produces the same story.
let state = 20261130;
const rand = () => {
  state = (state * 1664525 + 1013904223) % 4294967296;
  return state / 4294967296;
};
const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)]!;
const chance = (p: number) => rand() < p;
function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

const PATIENTS: [string, Gender, number][] = [
  ["Asha Pawar", "FEMALE", 34], ["Rohit Kulkarni", "MALE", 41], ["Sneha Joshi", "FEMALE", 28], ["Vikram Deshmukh", "MALE", 52],
  ["Ananya Iyer", "FEMALE", 7], ["Kiran Rao", "FEMALE", 36], ["Aarav Patil", "MALE", 5], ["Meenal Chavan", "FEMALE", 45],
  ["Suresh Reddy", "MALE", 63], ["Priya Nair", "FEMALE", 31], ["Omkar Jadhav", "MALE", 24], ["Lata Gokhale", "FEMALE", 58],
  ["Nikhil Shah", "MALE", 39], ["Gauri Bhosale", "FEMALE", 19], ["Manoj Gupta", "MALE", 47], ["Tanvi Mishra", "FEMALE", 26],
  ["Harsh Saxena", "MALE", 33], ["Rutuja Pillai", "FEMALE", 12], ["Anil Verma", "MALE", 68], ["Swati Agarwal", "FEMALE", 42],
  ["Pranav Kulkarni", "MALE", 9], ["Diya Sharma", "FEMALE", 22], ["Ganesh Pawar", "MALE", 55], ["Pallavi Shinde", "FEMALE", 38],
  ["Yash Chavan", "MALE", 17], ["Sunita Deshpande", "FEMALE", 61], ["Rahul Joshi", "MALE", 29], ["Isha Reddy", "FEMALE", 14],
  ["Prakash Iyer", "MALE", 50], ["Neha Bhatt", "FEMALE", 30],
];
const AREAS = ["Kothrud", "Baner", "Aundh", "Hadapsar", "Viman Nagar", "Wakad", "Shivajinagar", "Karve Nagar"];
const REASONS = ["Fever and cold", "Follow-up visit", "Cough for 3 days", "Headache", "Skin rash", "Routine check-up", "Stomach pain", "Back pain", "Allergy", "BP review"];
const DIAGNOSES = ["Acute viral fever", "Upper respiratory tract infection", "Tension headache", "Allergic rhinitis", "Contact dermatitis", "Gastritis", "Lumbar strain", "Essential hypertension (controlled)"];
const MEDICINES = [
  { medicineName: "Paracetamol 650", dosage: "650 mg", frequency: "1-0-1", durationDays: 3, timing: "After food", instructions: "Only if fever above 100°F" },
  { medicineName: "Cetirizine", dosage: "10 mg", frequency: "0-0-1", durationDays: 5, timing: "At bedtime", instructions: null },
  { medicineName: "Pantoprazole", dosage: "40 mg", frequency: "1-0-0", durationDays: 7, timing: "Empty stomach", instructions: "30 minutes before breakfast" },
  { medicineName: "Amoxicillin", dosage: "500 mg", frequency: "1-1-1", durationDays: 5, timing: "After food", instructions: "Complete the full course" },
  { medicineName: "Calamine lotion", dosage: "Thin layer", frequency: "1-0-1", durationDays: 7, timing: null, instructions: "External use only" },
  { medicineName: "Vitamin D3", dosage: "60000 IU", frequency: "Once a week", durationDays: 28, timing: "After food", instructions: null },
];

const DOCTORS = [
  { key: "arjun", name: "Dr. Arjun Deshpande", email: "dr.arjun@sanjeevani.test", specialization: "General Physician", qualification: "MBBS, MD (Medicine)", reg: "MMC-41207", fee: 500, slot: 15, online: true, days: [1, 2, 3, 4, 5, 6], windows: [{ startTime: "10:00", endTime: "13:00" }, { startTime: "17:00", endTime: "20:00" }] },
  { key: "kavya", name: "Dr. Kavya Iyer", email: "dr.kavya@sanjeevani.test", specialization: "Pediatrician", qualification: "MBBS, DCH", reg: "MMC-52931", fee: 600, slot: 20, online: true, days: [1, 2, 3, 4, 5], windows: [{ startTime: "09:30", endTime: "13:30" }] },
  { key: "rohan", name: "Dr. Rohan Mehta", email: "dr.rohan@sanjeevani.test", specialization: "Dermatologist", qualification: "MBBS, MD (Dermatology)", reg: "MMC-38814", fee: 800, slot: 30, online: false, days: [0, 2, 4, 6], windows: [{ startTime: "11:00", endTime: "15:00" }] },
] as const;
const isOnlineDoctor = (key: string) => DOCTORS.find((d) => d.key === key)!.online;
/** `npm run demo:single`: a typical small clinic, one doctor and one receptionist on the Basic plan. */
const SINGLE_DOCTOR = process.argv.includes("--single") || process.env.DEMO_SINGLE_DOCTOR === "1";
const ACTIVE_DOCTORS = SINGLE_DOCTOR ? DOCTORS.slice(0, 1) : DOCTORS;

async function wipe() {
  await db.$transaction([
    db.auditLog.deleteMany(),
    db.feedback.deleteMany(),
    db.notification.deleteMany(),
    db.whatsAppMessage.deleteMany(),
    db.whatsAppConversation.deleteMany(),
    db.payment.deleteMany(),
    db.invoiceItem.deleteMany(),
    db.invoice.deleteMany(),
    db.prescriptionItem.deleteMany(),
    db.prescription.deleteMany(),
    db.consultation.deleteMany(),
    db.queueEntry.deleteMany(),
    db.appointment.deleteMany(),
    db.medicalHistory.deleteMany(),
    db.patient.deleteMany(),
    db.doctorLeave.deleteMany(),
    db.doctorAvailability.deleteMany(),
    db.doctorProfile.deleteMany(),
    db.session.deleteMany(),
    db.user.deleteMany(),
    db.clinic.deleteMany(),
  ]);
}

async function main() {
  console.log("Seeding office demo data (all fictional)...");
  await wipe();
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const now = new Date();
  const today = toDateKey(now);

  const clinic = await db.clinic.create({
    data: {
      name: "Sanjeevani Family Clinic",
      code: "SFC",
      phone: "9800000101",
      email: "hello@sanjeevani-clinic.test",
      addressLine: "12, Lotus Plaza, Paud Road",
      city: "Pune",
      state: "Maharashtra",
      pincode: "411038",
      gstin: "27ABCDE1234F1Z5",
      isDemo: true,
      plan: SINGLE_DOCTOR ? "BASIC" : "PRO_MAX", // every extra is available; they start switched off (simple app) and can be turned on in Settings › Clinic profile
    },
  });
  const cid = clinic.id;

  const mkUser = (name: string, email: string, role: "CLINIC_ADMIN" | "RECEPTIONIST" | "DOCTOR", phone: string) =>
    db.user.create({ data: { clinicId: cid, name, email, role, passwordHash, phone } });
  const admin = await mkUser("Meera Kulkarni", "admin@sanjeevani.test", "CLINIC_ADMIN", "9800000111");
  const reception = await mkUser("Pooja Shinde", "reception@sanjeevani.test", "RECEPTIONIST", "9800000112");
  if (!SINGLE_DOCTOR) await mkUser("Rahul Jadhav", "reception2@sanjeevani.test", "RECEPTIONIST", "9800000113");

  type Doc = { id: string; name: string; fee: number; slot: number; days: readonly number[]; windows: readonly { startTime: string; endTime: string }[] };
  const doctors: Record<string, Doc> = {};
  for (const [i, d] of ACTIVE_DOCTORS.entries()) {
    const user = await mkUser(d.name, d.email, "DOCTOR", `980000012${i}`);
    const profile = await db.doctorProfile.create({
      data: {
        userId: user.id,
        clinicId: cid,
        specialization: d.specialization,
        qualification: d.qualification,
        registrationNumber: d.reg,
        consultationFee: d.fee * 100,
        slotDurationMinutes: d.slot,
        isAvailableOnline: d.online,
      },
    });
    await db.doctorAvailability.createMany({
      data: d.days.flatMap((dow) => d.windows.map((w) => ({ clinicId: cid, doctorId: profile.id, dayOfWeek: dow, ...w }))),
    });
    doctors[d.key] = { id: profile.id, name: d.name, fee: d.fee, slot: d.slot, days: d.days, windows: d.windows };
  }

  // Dr. Kavya is on leave on her first working day 3+ days from now (no bookings that day).
  let leaveDate = "";
  if (doctors.kavya) {
    for (let i = 3; i < 10 && !leaveDate; i++) if (doctors.kavya.days.includes(dayOfWeek(addDays(today, i)))) leaveDate = addDays(today, i);
    await db.doctorLeave.create({ data: { clinicId: cid, doctorId: doctors.kavya.id, date: leaveDate, reason: "Medical conference" } });
  }

  // ── 30 patients ──────────────────────────────────────────
  const patients: Patient[] = [];
  for (const [i, [fullName, gender, age]] of PATIENTS.entries()) {
    const noConsent = i === 12 || i === 20; // registered without WhatsApp consent
    const optedOut = i === 15 || i === 25; // replied STOP
    const createdAt = new Date(now.getTime() - (5 + Math.floor(rand() * 120)) * 86400000);
    const p = await db.patient.create({
      data: {
        clinicId: cid,
        patientCode: `SFC-${String(i + 1).padStart(5, "0")}`,
        fullName,
        gender,
        dateOfBirth: i % 3 === 0 ? null : new Date(Date.UTC(now.getUTCFullYear() - age, (i * 5) % 12, 1 + ((i * 7) % 27))),
        ageYears: i % 3 === 0 ? age : null,
        ageRecordedAt: i % 3 === 0 ? createdAt : null,
        mobile: `9${String(810000000 + i * 1371937).slice(0, 9)}`,
        email: i % 4 === 0 ? `${fullName.split(" ")[0]!.toLowerCase()}@example.com` : null,
        address: `${10 + i}, ${pick(AREAS)}, Pune`,
        whatsappConsent: !noConsent && !optedOut,
        whatsappConsentAt: noConsent ? null : createdAt,
        whatsappOptOutAt: optedOut ? new Date(now.getTime() - 3 * 86400000) : null,
        createdById: reception.id,
        createdAt,
      },
    });
    patients.push(p);
    if (i % 3 !== 2) {
      await db.medicalHistory.create({
        data: {
          clinicId: cid,
          patientId: p.id,
          allergies: i % 7 === 0 ? "Penicillin" : i % 11 === 0 ? "Sulfa drugs" : null,
          chronicConditions: age > 45 ? pick(["Hypertension", "Type 2 diabetes", "Hypothyroidism"]) : null,
          currentMedications: age > 55 ? "Amlodipine 5 mg 1-0-0" : null,
        },
      });
    }
  }
  await db.clinic.update({ where: { id: cid }, data: { patientSeq: patients.length } });
  const byName = (n: string) => patients.find((p) => p.fullName === n)!;
  // Kept free of appointments so they are easy to use in a live demo.
  const reservedForDemo = new Set([byName("Asha Pawar").id, byName("Kiran Rao").id]);

  // ── 40 appointments ─────────────────────────────────────
  type Candidate = { doctorKey: string; date: string; time: string };
  const candidates = (from: number, to: number): Candidate[] => {
    const out: Candidate[] = [];
    for (let offset = from; offset <= to; offset++) {
      const date = addDays(today, offset);
      for (const [key, d] of Object.entries(doctors)) {
        if (!d.days.includes(dayOfWeek(date)) || (key === "kavya" && date === leaveDate)) continue;
        for (const time of generateSlotTimes([...d.windows], d.slot)) out.push({ doctorKey: key, date, time });
      }
    }
    return out;
  };
  const byTime = (a: Candidate, b: Candidate) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time);
  const todayPick = shuffle(candidates(0, 0)).slice(0, 10).sort(byTime);
  const futurePick = shuffle(candidates(1, 6)).slice(0, 8).sort(byTime);
  const pastPick = shuffle(candidates(-10, -1)).slice(0, 40 - todayPick.length - futurePick.length).sort(byTime);

  const busy = new Set<string>();
  const usable = patients.filter((p) => !reservedForDemo.has(p.id));
  const choosePatient = (startsAt: Date) => {
    for (let tries = 0; tries < 50; tries++) {
      const p = pick(usable);
      const k = `${p.id}|${startsAt.toISOString()}`;
      if (!busy.has(k)) {
        busy.add(k);
        return p;
      }
    }
    return usable[0]!;
  };

  let invoiceSeq = 0;
  const counts = { appointments: 0, consultations: 0, invoices: 0 };

  async function createAppt(
    c: Candidate,
    status: AppointmentStatus,
    extra: { type?: "IN_PERSON" | "ONLINE"; source?: "CLINIC" | "WHATSAPP"; patientId?: string; followUpOfId?: string } = {},
  ) {
    const d = doctors[c.doctorKey]!;
    const startsAt = clinicDateTime(c.date, c.time);
    const patient = extra.patientId ? patients.find((p) => p.id === extra.patientId)! : choosePatient(startsAt);
    const type = extra.type ?? "IN_PERSON";
    const appt = await db.appointment.create({
      data: {
        clinicId: cid,
        patientId: patient.id,
        doctorId: d.id,
        startsAt,
        endsAt: new Date(startsAt.getTime() + d.slot * 60000),
        type,
        onlineMode: type === "ONLINE" ? "VIDEO" : null,
        // Fictional placeholder link on the reserved example.com domain.
        meetingLink: type === "ONLINE" ? `https://meet.example.com/sfc-${Math.floor(rand() * 1e6)}` : null,
        status,
        source: extra.source ?? (chance(0.25) ? "WHATSAPP" : "CLINIC"),
        reason: extra.followUpOfId ? "Follow-up visit" : pick(REASONS),
        followUpOfId: extra.followUpOfId ?? null,
        slotKey: status === "CANCELLED" ? null : slotKeyFor(d.id, startsAt),
        cancelledAt: status === "CANCELLED" ? new Date(startsAt.getTime() - 86400000) : null,
        cancelReason: status === "CANCELLED" ? "Patient requested cancellation" : null,
        createdById: reception.id,
        createdAt: new Date(startsAt.getTime() - 3 * 86400000),
      },
    });
    counts.appointments++;
    return { appt, patient, doctor: d };
  }

  async function completeVisit(
    apptId: string,
    patientId: string,
    startsAt: Date,
    doctorKey: string,
    opts: { bill: "paid" | "unpaid" | "partial" | "none"; followUp?: string | null; corrected?: boolean },
  ) {
    const d = doctors[doctorKey]!;
    const completedAt = new Date(startsAt.getTime() + 12 * 60000);
    const consultation = await db.consultation.create({
      data: {
        clinicId: cid,
        appointmentId: apptId,
        doctorId: d.id,
        patientId,
        status: "COMPLETED",
        chiefComplaint: pick(REASONS),
        symptoms: pick(["Since 2 days", "On and off for a week", "Worse at night", "After meals"]),
        bloodPressure: `${112 + Math.floor(rand() * 24)}/${72 + Math.floor(rand() * 12)}`,
        pulse: 70 + Math.floor(rand() * 18),
        temperatureC: Math.round((36.6 + rand() * 1.8) * 10) / 10,
        weightKg: Math.round((40 + rand() * 40) * 10) / 10,
        diagnosis: pick(DIAGNOSES),
        clinicalNotes: "Examined. Advised rest and fluids. Review if symptoms persist.",
        followUpDate: opts.followUp ?? null,
        startedAt: startsAt,
        completedAt,
      },
    });
    const items = [pick(MEDICINES), pick(MEDICINES)].filter((m, i, arr) => arr.findIndex((x) => x.medicineName === m.medicineName) === i);
    const v1 = await db.prescription.create({
      data: {
        clinicId: cid,
        consultationId: consultation.id,
        doctorId: d.id,
        patientId,
        version: 1,
        status: opts.corrected ? "SUPERSEDED" : "ISSUED",
        issuedAt: completedAt,
        advice: "Drink plenty of water. Rest well.",
        followUpDate: opts.followUp ?? null,
        items: { create: items.map((m, i) => ({ ...m, sortOrder: i })) },
      },
    });
    let prescriptionId = v1.id;
    if (opts.corrected) {
      const v2 = await db.prescription.create({
        data: {
          clinicId: cid,
          consultationId: consultation.id,
          doctorId: d.id,
          patientId,
          version: 2,
          status: "ISSUED",
          supersedesId: v1.id,
          issuedAt: new Date(completedAt.getTime() + 20 * 60000),
          advice: "Drink plenty of water. Rest well. (Dose corrected)",
          followUpDate: opts.followUp ?? null,
          items: { create: items.map((m, i) => ({ ...m, durationDays: m.durationDays + 2, sortOrder: i })) },
        },
      });
      prescriptionId = v2.id;
    }
    counts.consultations++;
    let invoiceId: string | null = null;
    if (opts.bill !== "none") {
      invoiceSeq++;
      const lines: { kind: "CONSULTATION" | "PROCEDURE"; description: string; quantity: number; unitPrice: number }[] = [
        { kind: "CONSULTATION", description: `Consultation - ${d.name}`, quantity: 1, unitPrice: d.fee * 100 },
      ];
      if (chance(0.25)) lines.push({ kind: "PROCEDURE", description: pick(["Dressing", "Nebulisation", "ECG"]), quantity: 1, unitPrice: pick([150, 250, 300]) * 100 });
      const total = lines.reduce((t, l) => t + l.quantity * l.unitPrice, 0);
      const paid = opts.bill === "paid" ? total : opts.bill === "partial" ? Math.round(total / 2) : 0;
      const inv = await db.invoice.create({
        data: {
          clinicId: cid,
          invoiceNumber: `INV-SFC-${String(invoiceSeq).padStart(6, "0")}`,
          patientId,
          appointmentId: apptId,
          subtotal: total,
          total,
          amountPaid: paid,
          status: paid === 0 ? "UNPAID" : paid < total ? "PARTIALLY_PAID" : "PAID",
          issuedAt: new Date(completedAt.getTime() + 5 * 60000),
          createdById: reception.id,
          items: { create: lines.map((l, i) => ({ ...l, clinicId: cid, amount: l.quantity * l.unitPrice, sortOrder: i })) },
        },
      });
      invoiceId = inv.id;
      if (paid) {
        await db.payment.create({
          data: {
            clinicId: cid,
            invoiceId: inv.id,
            amount: paid,
            method: pick(["CASH", "UPI", "UPI", "CARD"] as const),
            reference: chance(0.5) ? `UPI${Math.floor(rand() * 1e9)}` : null,
            receivedById: reception.id,
            paidAt: new Date(completedAt.getTime() + 8 * 60000),
          },
        });
      }
      counts.invoices++;
    }
    return { prescriptionId, invoiceId };
  }

  // Past visits: mostly completed, a few cancelled or no-show.
  type Visit = { apptId: string; patientId: string; doctorKey: string; startsAt: Date; prescriptionId: string; invoiceId: string | null };
  const pastVisits: Visit[] = [];
  for (const [i, c] of pastPick.entries()) {
    const status: AppointmentStatus = i % 9 === 4 ? "CANCELLED" : i % 11 === 7 ? "NO_SHOW" : "COMPLETED";
    const { appt, patient } = await createAppt(c, status);
    if (status !== "COMPLETED") continue;
    // Follow-ups: one due tomorrow (shows the reminder in the demo), one later this week.
    const followUp = i === pastPick.length - 2 ? addDays(today, 1) : i === pastPick.length - 5 ? addDays(today, 5) : null;
    const bill = i % 6 === 5 ? "unpaid" : i % 13 === 3 ? "partial" : "paid";
    const r = await completeVisit(appt.id, patient.id, appt.startsAt, c.doctorKey, { bill, followUp, corrected: i === 3 });
    pastVisits.push({ apptId: appt.id, patientId: patient.id, doctorKey: c.doctorKey, startsAt: appt.startsAt, ...r });
  }

  // Today: completed, one with the doctor, a few waiting, the rest still to arrive (by position, so it works at any hour).
  const onlineCand = todayPick.length > 4 ? [...todayPick].reverse().find((c) => isOnlineDoctor(c.doctorKey)) : undefined;
  const inPersonToday = todayPick.filter((c) => c !== onlineCand);
  const doneCount = Math.floor(inPersonToday.length * 0.3);
  const tokenByDoctor: Record<string, number> = {};
  for (const [i, c] of inPersonToday.entries()) {
    const qStatus: "COMPLETED" | "IN_CONSULTATION" | "WAITING" | null =
      i < doneCount ? "COMPLETED" : i === doneCount ? "IN_CONSULTATION" : i <= doneCount + 3 ? "WAITING" : null;
    const { appt, patient } = await createAppt(c, qStatus ?? "BOOKED", { type: "IN_PERSON" });
    if (!qStatus) continue;
    tokenByDoctor[c.doctorKey] = (tokenByDoctor[c.doctorKey] ?? 0) + 1;
    await db.queueEntry.create({
      data: {
        clinicId: cid,
        doctorId: doctors[c.doctorKey]!.id,
        patientId: patient.id,
        appointmentId: appt.id,
        queueDate: today,
        tokenNumber: tokenByDoctor[c.doctorKey]!,
        status: qStatus,
        checkedInAt: new Date(appt.startsAt.getTime() - 10 * 60000),
        calledAt: qStatus === "WAITING" ? null : appt.startsAt,
        completedAt: qStatus === "COMPLETED" ? new Date(appt.startsAt.getTime() + 12 * 60000) : null,
      },
    });
    if (qStatus === "COMPLETED") {
      // The first is billed; the rest are left "ready to bill" for the demo.
      await completeVisit(appt.id, patient.id, appt.startsAt, c.doctorKey, { bill: i === 0 ? "paid" : "none" });
    } else if (qStatus === "IN_CONSULTATION") {
      await db.consultation.create({
        data: {
          clinicId: cid,
          appointmentId: appt.id,
          doctorId: doctors[c.doctorKey]!.id,
          patientId: patient.id,
          status: "IN_PROGRESS",
          chiefComplaint: pick(REASONS),
          bloodPressure: "124/82",
          pulse: 78,
          startedAt: appt.startsAt,
        },
      });
    }
  }
  if (onlineCand) await createAppt(onlineCand, "BOOKED", { type: "ONLINE" });

  // Future: a WhatsApp booking (with its chat), an online visit and a booked follow-up.
  const whatsappBooker = byName("Rohit Kulkarni");
  let whatsappAppt: { startsAt: Date; doctorName: string } | null = null;
  let onlineDone = false;
  for (const [i, c] of futurePick.entries()) {
    if (i === 0) {
      const { appt, doctor } = await createAppt(c, "BOOKED", { source: "WHATSAPP", patientId: whatsappBooker.id });
      whatsappAppt = { startsAt: appt.startsAt, doctorName: doctor.name };
    } else if (!onlineDone && isOnlineDoctor(c.doctorKey)) {
      onlineDone = true;
      await createAppt(c, "BOOKED", { type: "ONLINE" });
    } else if (i === futurePick.length - 1 && pastVisits[0]) {
      await createAppt(c, "BOOKED", { patientId: pastVisits[0].patientId, followUpOfId: pastVisits[0].apptId });
    } else {
      await createAppt(c, "BOOKED");
    }
  }
  await db.clinic.update({ where: { id: cid }, data: { invoiceSeq } });

  // ── WhatsApp conversations (history written directly) ────
  const minutesAgo = (m: number) => new Date(now.getTime() - m * 60000);
  async function conversation(patientId: string, status: "BOT" | "HANDOFF_REQUESTED" | "ESCALATED", extra: { clinicalTopic?: boolean; escalatedToId?: string } = {}) {
    const p = patients.find((x) => x.id === patientId)!;
    return db.whatsAppConversation.create({
      data: {
        clinicId: cid,
        patientId,
        waPhone: `+91${p.mobile}`,
        status,
        clinicalTopic: !!extra.clinicalTopic,
        escalatedToId: extra.escalatedToId ?? null,
        escalatedAt: extra.escalatedToId ? minutesAgo(40) : null,
        lastMessageAt: now,
      },
    });
  }
  type Msg = {
    in?: boolean;
    sender?: "PATIENT" | "BOT" | "STAFF" | "DOCTOR" | "SYSTEM";
    body: string;
    ago: number;
    buttons?: { id: string; title: string }[];
    confidential?: boolean;
  };
  async function messages(conversationId: string, list: Msg[]) {
    for (const m of list) {
      await db.whatsAppMessage.create({
        data: {
          clinicId: cid,
          conversationId,
          direction: m.in ? "INBOUND" : "OUTBOUND",
          sender: m.sender ?? (m.in ? "PATIENT" : "BOT"),
          body: m.body,
          buttons: m.buttons ? JSON.stringify(m.buttons) : null,
          confidential: !!m.confidential,
          status: m.in ? "RECEIVED" : "READ",
          deliveredAt: m.in ? null : minutesAgo(m.ago),
          readAt: m.in ? null : minutesAgo(m.ago),
          createdAt: minutesAgo(m.ago),
        },
      });
    }
    await db.whatsAppConversation.update({ where: { id: conversationId }, data: { lastMessageAt: minutesAgo(Math.min(...list.map((m) => m.ago))) } });
  }
  const menuButtons = [
    { id: "m:book", title: "Book appointment" },
    { id: "m:upcoming", title: "My appointments" },
    { id: "m:talk", title: "Talk to clinic" },
  ];

  // 1. Booked through the bot.
  if (whatsappAppt) {
    const c1 = await conversation(whatsappBooker.id, "BOT");
    await messages(c1.id, [
      { in: true, body: "Hi", ago: 600 },
      { body: `Namaste! This is ${clinic.name} on WhatsApp.\nHow can we help you today?`, ago: 599.9, buttons: menuButtons },
      { in: true, body: "Book appointment", ago: 599 },
      { body: "Which doctor would you like to see?", ago: 598.9 },
      { in: true, body: whatsappAppt.doctorName, ago: 598 },
      {
        body: `✅ Booked! Your appointment with ${whatsappAppt.doctorName} is on ${formatDateTime(whatsappAppt.startsAt)}. Please arrive 10 minutes early and check in at reception.`,
        ago: 597,
        buttons: [{ id: "m:upcoming", title: "My appointments" }, { id: "menu", title: "Main menu" }],
      },
    ]);
  }

  // 2. Waiting for a reply from reception.
  const c2 = await conversation(byName("Priya Nair").id, "HANDOFF_REQUESTED");
  await messages(c2.id, [
    { in: true, body: "Talk to clinic", ago: 25 },
    { body: "What would you like to talk about?", ago: 24.9, buttons: [{ id: "talk:admin", title: "Appointments or bills" }, { id: "talk:medical", title: "Question for my doctor" }] },
    { in: true, body: "Appointments or bills", ago: 24 },
    { body: "Please type your message. Our reception team will reply here during clinic hours.", ago: 23.9 },
    { in: true, body: "Hello, can I get a printed copy of my last bill when I come tomorrow?", ago: 23 },
  ]);

  // 3. A medical question escalated to Dr. Arjun. Reception sees it redacted.
  const recentArjun = pastVisits.filter((v) => v.doctorKey === "arjun" && patients.find((p) => p.id === v.patientId)!.whatsappConsent).at(-1);
  if (recentArjun) {
    const c3 = await conversation(recentArjun.patientId, "ESCALATED", { clinicalTopic: true, escalatedToId: doctors.arjun!.id });
    await messages(c3.id, [
      { in: true, body: "Question for my doctor", ago: 90 },
      { body: "Please type your question. It will be shared only with your doctor, who will reply here. I can't give medical advice. In an emergency, call 112 or go to the nearest hospital.", ago: 89.9 },
      { in: true, body: "I still have a mild fever on day 3 of the tablets. Should I continue the same dose?", ago: 89, confidential: true },
      { sender: "SYSTEM", body: `Your question has been shared with ${doctors.arjun!.name}. The doctor will reply in this chat. In an emergency, call 112.`, ago: 40 },
    ]);
  }

  // 4. Opted out with STOP.
  const c4 = await conversation(patients[15]!.id, "BOT");
  await messages(c4.id, [
    { in: true, body: "STOP", ago: 3 * 24 * 60 },
    { body: "You have unsubscribed from clinic messages. You will not receive reminders or updates. Reply START anytime to subscribe again.", ago: 3 * 24 * 60 - 0.1 },
  ]);

  // 5. Messages the notification engine sent after recent visits (with matching notification rows).
  for (const v of pastVisits.slice(-3)) {
    const p = patients.find((x) => x.id === v.patientId)!;
    if (!p.whatsappConsent) continue;
    const conv = (await db.whatsAppConversation.findFirst({ where: { clinicId: cid, patientId: p.id } })) ?? (await conversation(p.id, "BOT"));
    const doc = doctors[v.doctorKey]!;
    const sentAgo = Math.max(30, Math.round((now.getTime() - v.startsAt.getTime()) / 60000) - 20);
    const notes: {
      key: string;
      template: string;
      type: "PRESCRIPTION" | "INVOICE" | "CONSULTATION_COMPLETED";
      title: string;
      body: string;
      confidential?: boolean;
      attachment?: { type: "PRESCRIPTION" | "INVOICE"; id: string };
      buttons?: { id: string; title: string }[];
    }[] = [
      {
        key: `rx-issued:${v.prescriptionId}`,
        template: "prescription.issued",
        type: "PRESCRIPTION",
        title: "Your prescription",
        body: `${doc.name} has issued your prescription. Tap the document to view it.`,
        confidential: true,
        attachment: { type: "PRESCRIPTION", id: v.prescriptionId },
      },
      {
        key: `visit-done:${v.apptId}`,
        template: "consultation.completed",
        type: "CONSULTATION_COMPLETED",
        title: "Thank you for visiting",
        body: `Thank you for visiting ${clinic.name} today, ${p.fullName.split(" ")[0]}. Get well soon!`,
        buttons: [{ id: `fb:start:${v.apptId}`, title: "Rate your visit" }, { id: "menu", title: "Main menu" }],
      },
    ];
    if (v.invoiceId) {
      const inv = await db.invoice.findUniqueOrThrow({ where: { id: v.invoiceId } });
      notes.push({
        key: `invoice:${inv.id}`,
        template: "invoice.generated",
        type: "INVOICE",
        title: "Your bill",
        body: `Your bill ${inv.invoiceNumber} for ₹${inv.total / 100} is ready. Amount due: ₹${(inv.total - inv.amountPaid) / 100}.`,
        attachment: { type: "INVOICE", id: inv.id },
      });
    }
    for (const [k, n] of notes.entries()) {
      const at = minutesAgo(sentAgo - k);
      const notif = await db.notification.create({
        data: {
          clinicId: cid,
          patientId: p.id,
          appointmentId: v.apptId,
          prescriptionId: n.type === "PRESCRIPTION" ? v.prescriptionId : null,
          invoiceId: n.type === "INVOICE" ? v.invoiceId : null,
          channel: "WHATSAPP",
          type: n.type,
          templateKey: n.template,
          title: n.title,
          body: n.body,
          dedupeKey: n.key,
          status: "SENT",
          attempts: 1,
          sentAt: at,
          createdAt: at,
        },
      });
      await db.whatsAppMessage.create({
        data: {
          clinicId: cid,
          conversationId: conv.id,
          direction: "OUTBOUND",
          sender: "SYSTEM",
          body: n.body,
          buttons: n.buttons ? JSON.stringify(n.buttons) : null,
          confidential: !!n.confidential,
          attachmentType: n.attachment?.type ?? null,
          attachmentId: n.attachment?.id ?? null,
          templateName: n.template,
          status: "READ",
          notificationId: notif.id,
          deliveredAt: at,
          readAt: at,
          createdAt: at,
        },
      });
    }
  }

  // ── Feedback ─────────────────────────────────────────────
  const fb = [
    [5, "Very quick and the doctor explained everything clearly."],
    [4, "Good experience. Waiting time was a little long."],
    [5, null],
    [3, "Parking was difficult."],
    [5, "Booking on WhatsApp was very easy."],
  ] as const;
  for (const [i, [rating, comment]] of fb.entries()) {
    const v = pastVisits[i];
    if (!v) break;
    await db.feedback.create({
      data: { clinicId: cid, patientId: v.patientId, appointmentId: v.apptId, rating, comment, createdAt: new Date(v.startsAt.getTime() + 3 * 3600000) },
    });
  }

  await db.auditLog.create({
    data: { clinicId: cid, actorId: admin.id, action: "demo.seed", entityType: "Clinic", entityId: cid, metadata: JSON.stringify({ leaveDate }) },
  });

  console.log(`${clinic.name}: ${patients.length} patients, ${counts.appointments} appointments, ${counts.consultations} consultations, ${counts.invoices} invoices`);
  if (leaveDate) console.log(`Dr. Kavya Iyer on leave: ${formatDateKey(leaveDate)}`);
  if (SINGLE_DOCTOR) console.log("Single-doctor clinic (Basic plan): Dr. Arjun Deshpande, one receptionist");
  console.log(`Demo password for every user: ${DEMO_PASSWORD}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
