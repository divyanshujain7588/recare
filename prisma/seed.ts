/**
 * Demo seed. Every clinic, person, phone number and email here is fictional.
 * Re-running the seed wipes and recreates all data, with dates relative to "today".
 */
import { PrismaClient, type AppointmentStatus, type Gender, type Prisma } from "@prisma/client";
import { hashPassword } from "../src/lib/auth/password";
import { generateSlotTimes, slotKeyFor } from "../src/lib/scheduling";
import { addDays, clinicDateTime, dayOfWeek, toDateKey } from "../src/lib/time";

const db = new PrismaClient();
export const DEMO_PASSWORD = "Clinic@123";

// Small deterministic PRNG so every seed produces the same shape of data.
let state = 20261129;
const rand = () => {
  state = (state * 1664525 + 1013904223) % 4294967296;
  return state / 4294967296;
};
const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)]!;
const chance = (p: number) => rand() < p;

const FIRST_M = ["Aarav", "Vihaan", "Aditya", "Rahul", "Siddharth", "Karan", "Nikhil", "Pranav", "Omkar", "Yash", "Rohit", "Sameer", "Tushar", "Harsh", "Manoj", "Suresh", "Ganesh", "Vikram", "Anil", "Prakash"];
const FIRST_F = ["Ananya", "Diya", "Isha", "Priya", "Sneha", "Neha", "Kavita", "Shruti", "Aditi", "Pallavi", "Rutuja", "Meenal", "Swati", "Gauri", "Lata", "Sunita", "Asha", "Riya", "Tanvi", "Nisha"];
const LAST = ["Patil", "Joshi", "Kulkarni", "Deshmukh", "Pawar", "Jadhav", "Gokhale", "Sharma", "Verma", "Nair", "Reddy", "Gupta", "Agarwal", "Bhosale", "Chavan", "Shah", "Mishra", "Iyer", "Pillai", "Saxena"];
const AREAS = ["Kothrud", "Baner", "Aundh", "Hadapsar", "Viman Nagar", "Wakad", "Shivajinagar", "Karve Nagar", "Erandwane", "Kharadi"];
const REASONS = ["Fever and cold", "Follow-up visit", "Cough for 3 days", "Headache", "Skin rash", "Routine check-up", "Stomach pain", "Back pain", "Allergy", "BP review", "Diabetes review", "Child vaccination query", null, null];
const ALLERGIES = ["Penicillin", "Sulfa drugs", "Peanuts", "Dust mites", null, null, null, null];
const CONDITIONS = ["Type 2 diabetes", "Hypertension", "Hypothyroidism", "Asthma", null, null, null];
const DIAGNOSES = ["Acute viral fever", "Upper respiratory tract infection", "Tension headache", "Allergic rhinitis", "Contact dermatitis", "Gastritis", "Lumbar strain", "Essential hypertension (controlled)", "Type 2 diabetes (follow-up)", "Acne vulgaris"];
const MEDICINES = [
  { medicineName: "Paracetamol 650", dosage: "650 mg", frequency: "1-0-1", durationDays: 3, timing: "After food", instructions: "Only if fever above 100°F" },
  { medicineName: "Cetirizine", dosage: "10 mg", frequency: "0-0-1", durationDays: 5, timing: "At bedtime", instructions: null },
  { medicineName: "Pantoprazole", dosage: "40 mg", frequency: "1-0-0", durationDays: 7, timing: "Empty stomach", instructions: "30 minutes before breakfast" },
  { medicineName: "Amoxicillin", dosage: "500 mg", frequency: "1-1-1", durationDays: 5, timing: "After food", instructions: "Complete the full course" },
  { medicineName: "ORS sachet", dosage: "1 sachet", frequency: "1-1-1", durationDays: 3, timing: null, instructions: "Mix in 1 litre water" },
  { medicineName: "Calamine lotion", dosage: "Thin layer", frequency: "1-0-1", durationDays: 7, timing: null, instructions: "External use only" },
  { medicineName: "Vitamin D3", dosage: "60000 IU", frequency: "Once a week", durationDays: 56, timing: "After food", instructions: null },
];

type DoctorSeed = {
  leaveInDays?: number; // mark the doctor's first working day on/after today+N as leave
  name: string;
  email: string;
  specialization: string;
  qualification: string;
  feeRupees: number;
  slot: number;
  days: number[];
  windows: { startTime: string; endTime: string }[];
};

async function wipe() {
  // Children first.
  await db.$transaction([
    db.auditLog.deleteMany(),
    db.notification.deleteMany(),
    db.invoiceItem.deleteMany(),
    db.medicalHistory.deleteMany(),
    db.doctorLeave.deleteMany(),
    db.whatsAppMessage.deleteMany(),
    db.whatsAppConversation.deleteMany(),
    db.payment.deleteMany(),
    db.invoice.deleteMany(),
    db.prescriptionItem.deleteMany(),
    db.prescription.deleteMany(),
    db.consultation.deleteMany(),
    db.queueEntry.deleteMany(),
    db.appointment.deleteMany(),
    db.patient.deleteMany(),
    db.doctorAvailability.deleteMany(),
    db.doctorProfile.deleteMany(),
    db.session.deleteMany(),
    db.user.deleteMany(),
    db.clinic.deleteMany(),
  ]);
}

function randomMobile() {
  return `${pick(["98", "97", "96", "88", "77", "70"])}${String(Math.floor(rand() * 1e8)).padStart(8, "0")}`;
}

async function seedClinic(opts: {
  clinic: Prisma.ClinicCreateInput;
  admin: { name: string; email: string };
  receptionist?: { name: string; email: string };
  doctors: DoctorSeed[];
  patientCount: number;
  passwordHash: string;
  city: string;
  areas: string[];
}) {
  const clinic = await db.clinic.create({ data: opts.clinic });
  const admin = await db.user.create({
    data: { clinicId: clinic.id, name: opts.admin.name, email: opts.admin.email, role: "CLINIC_ADMIN", passwordHash: opts.passwordHash, phone: randomMobile() },
  });
  const receptionist = opts.receptionist
    ? await db.user.create({
        data: { clinicId: clinic.id, name: opts.receptionist.name, email: opts.receptionist.email, role: "RECEPTIONIST", passwordHash: opts.passwordHash, phone: randomMobile() },
      })
    : null;
  const staffId = receptionist?.id ?? admin.id;

  const doctors = [];
  for (const d of opts.doctors) {
    const user = await db.user.create({
      data: { clinicId: clinic.id, name: d.name, email: d.email, role: "DOCTOR", passwordHash: opts.passwordHash, phone: randomMobile() },
    });
    const profile = await db.doctorProfile.create({
      data: {
        userId: user.id,
        clinicId: clinic.id,
        specialization: d.specialization,
        qualification: d.qualification,
        registrationNumber: `MMC-${Math.floor(10000 + rand() * 89999)}`,
        consultationFee: d.feeRupees * 100,
        slotDurationMinutes: d.slot,
      },
    });
    await db.doctorAvailability.createMany({
      data: d.days.flatMap((dayOfWeek) => d.windows.map((w) => ({ clinicId: clinic.id, doctorId: profile.id, dayOfWeek, ...w }))),
    });
    doctors.push({ ...d, profile, user });
  }

  // Patients
  const now = new Date();
  const patients = [];
  for (let i = 1; i <= opts.patientCount; i++) {
    const gender: Gender = i % 11 === 0 ? "OTHER" : chance(0.5) ? "MALE" : "FEMALE";
    const first = gender === "FEMALE" ? pick(FIRST_F) : pick(FIRST_M);
    const fullName = `${first} ${pick(LAST)}`;
    const useDob = chance(0.7);
    const age = Math.floor(2 + rand() * 75);
    const consent = chance(0.8);
    const createdAt = i > opts.patientCount - 2 ? now : new Date(now.getTime() - Math.floor(rand() * 150) * 86400000);
    patients.push(
      await db.patient.create({
        data: {
          clinicId: clinic.id,
          patientCode: `${opts.clinic.code}-${String(i).padStart(5, "0")}`,
          fullName,
          gender,
          dateOfBirth: useDob ? new Date(Date.UTC(now.getUTCFullYear() - age, Math.floor(rand() * 12), 1 + Math.floor(rand() * 28))) : null,
          ageYears: useDob ? null : age,
          ageRecordedAt: useDob ? null : createdAt,
          mobile: randomMobile(),
          email: chance(0.4) ? `${first.toLowerCase()}.${i}@example.com` : null,
          address: `${Math.floor(1 + rand() * 200)}, ${pick(opts.areas)}, ${opts.city}`,
          whatsappConsent: consent,
          whatsappConsentAt: consent ? createdAt : null,
          createdById: staffId,
          createdAt,
        },
      }),
    );
  }
  await db.clinic.update({ where: { id: clinic.id }, data: { patientSeq: opts.patientCount } });
  for (const p of patients) {
    if (!chance(0.65)) continue;
    await db.medicalHistory.create({
      data: {
        clinicId: clinic.id,
        patientId: p.id,
        allergies: pick(ALLERGIES),
        chronicConditions: pick(CONDITIONS),
        currentMedications: chance(0.3) ? "Metformin 500 mg 1-0-1" : null,
        familyHistory: chance(0.3) ? "Father: hypertension" : null,
      },
    });
  }

  // Appointments from 14 days ago to 7 days ahead.
  const today = toDateKey();
  const busy = new Set<string>(); // patientId|startsAt
  let invoiceSeq = 0;
  const counts = { appointments: 0, consultations: 0, invoices: 0 };

  for (const doc of doctors) {
    const todays: { id: string; patientId: string; startsAt: Date; type: "IN_PERSON" | "ONLINE" }[] = [];
    let leaveDate: string | null = null;
    if (doc.leaveInDays != null) {
      for (let i = doc.leaveInDays; i < doc.leaveInDays + 7 && !leaveDate; i++) {
        if (doc.days.includes(dayOfWeek(addDays(today, i)))) leaveDate = addDays(today, i);
      }
      if (leaveDate) {
        await db.doctorLeave.create({ data: { clinicId: clinic.id, doctorId: doc.profile.id, date: leaveDate, reason: "Medical conference" } });
      }
    }
    for (let offset = -14; offset <= 7; offset++) {
      const date = addDays(today, offset);
      if (!doc.days.includes(dayOfWeek(date)) || date === leaveDate) continue;
      const times = generateSlotTimes(doc.windows, doc.slot);
      const fill = offset < 0 ? 0.45 : offset === 0 ? 0.6 : 0.25;

      for (const time of times) {
        if (!chance(fill)) continue;
        const patient = pick(patients);
        const startsAt = clinicDateTime(date, time);
        const key = `${patient.id}|${startsAt.toISOString()}`;
        if (busy.has(key)) continue;
        busy.add(key);

        let status: AppointmentStatus = "BOOKED";
        if (offset < 0) status = chance(0.82) ? "COMPLETED" : chance(0.6) ? "CANCELLED" : "NO_SHOW";
        const type = chance(0.15) ? "ONLINE" : "IN_PERSON";
        const onlineMode = type === "ONLINE" ? pick(["VIDEO", "VIDEO", "AUDIO", "CHAT"] as const) : null;
        const appt = await db.appointment.create({
          data: {
            clinicId: clinic.id,
            patientId: patient.id,
            doctorId: doc.profile.id,
            startsAt,
            endsAt: new Date(startsAt.getTime() + doc.slot * 60000),
            type,
            status,
            onlineMode,
            // Fictional placeholder links on the reserved example.com domain.
            meetingLink: onlineMode && chance(0.7) ? `https://meet.example.com/${opts.clinic.code.toLowerCase()}-${Math.floor(rand() * 1e6)}` : null,
            source: chance(0.25) ? "WHATSAPP" : "CLINIC",
            reason: pick(REASONS),
            slotKey: status === "CANCELLED" ? null : slotKeyFor(doc.profile.id, startsAt),
            cancelledAt: status === "CANCELLED" ? new Date(startsAt.getTime() - 86400000) : null,
            cancelReason: status === "CANCELLED" ? "Patient requested cancellation" : null,
            createdById: staffId,
            createdAt: new Date(startsAt.getTime() - (2 + Math.floor(rand() * 5)) * 86400000),
          },
        });
        counts.appointments++;
        if (offset === 0) todays.push({ id: appt.id, patientId: patient.id, startsAt, type });
        if (status === "COMPLETED") {
          // Most past visits are billed; a few from the last 3 days are left "ready to bill".
          await completeVisit(appt.id, patient.id, startsAt, doc.profile.id, doc.feeRupees, offset < -3 || chance(0.6) ? "bill" : "none");
        }
        if (offset > 0 && patient.whatsappConsent) {
          await db.notification.create({
            data: {
              clinicId: clinic.id,
              patientId: patient.id,
              appointmentId: appt.id,
              channel: "WHATSAPP",
              type: "APPOINTMENT_CONFIRMATION",
              status: "PENDING",
              title: "Appointment confirmed",
              body: `Your appointment with ${doc.name} is confirmed.`,
            },
          });
        }
      }
    }

    // Today's queue, assigned by position so the demo looks alive at any hour:
    // first ~40% completed, then one with the doctor, then up to 3 waiting, rest still to arrive.
    const inPerson = todays.filter((t) => t.type === "IN_PERSON");
    const doneCount = Math.floor(inPerson.length * 0.4);
    let token = 0;
    for (const [i, a] of inPerson.entries()) {
      let qStatus: "COMPLETED" | "IN_CONSULTATION" | "WAITING" | null = null;
      if (i < doneCount) qStatus = "COMPLETED";
      else if (i === doneCount) qStatus = "IN_CONSULTATION";
      else if (i <= doneCount + 3) qStatus = "WAITING";
      if (!qStatus) continue;
      token++;
      const checkedInAt = new Date(a.startsAt.getTime() - 10 * 60000);
      await db.queueEntry.create({
        data: {
          clinicId: clinic.id,
          doctorId: doc.profile.id,
          patientId: a.patientId,
          appointmentId: a.id,
          queueDate: today,
          tokenNumber: token,
          status: qStatus,
          checkedInAt,
          calledAt: qStatus === "WAITING" ? null : a.startsAt,
          completedAt: qStatus === "COMPLETED" ? new Date(a.startsAt.getTime() + doc.slot * 60000) : null,
        },
      });
      await db.appointment.update({ where: { id: a.id }, data: { status: qStatus } });
      if (qStatus === "COMPLETED") {
        // Half of today's finished visits are still waiting for reception to bill them.
        await completeVisit(a.id, a.patientId, a.startsAt, doc.profile.id, doc.feeRupees, chance(0.5) ? "bill" : "none");
      } else if (qStatus === "IN_CONSULTATION") {
        await db.consultation.create({
          data: {
            clinicId: clinic.id,
            appointmentId: a.id,
            doctorId: doc.profile.id,
            patientId: a.patientId,
            status: "IN_PROGRESS",
            chiefComplaint: pick(REASONS.filter(Boolean)) as string,
            bloodPressure: "124/82",
            pulse: 78,
            startedAt: a.startsAt,
          },
        });
      }
    }
  }
  await db.clinic.update({ where: { id: clinic.id }, data: { invoiceSeq } });

  async function completeVisit(appointmentId: string, patientId: string, startsAt: Date, doctorId: string, feeRupees: number, billing: "bill" | "none") {
    const visitDate = toDateKey(startsAt);
    const followUp = chance(0.3) ? addDays(visitDate, pick([7, 10, 14])) : null;
    const consultation = await db.consultation.create({
      data: {
        clinicId: clinic.id,
        appointmentId,
        doctorId,
        patientId,
        status: "COMPLETED",
        chiefComplaint: pick(REASONS.filter(Boolean)) as string,
        symptoms: pick(["Since 2 days", "On and off for a week", "Worse at night", "After meals"]),
        bloodPressure: `${110 + Math.floor(rand() * 30)}/${70 + Math.floor(rand() * 15)}`,
        pulse: 70 + Math.floor(rand() * 20),
        temperatureC: Math.round((36.6 + rand() * 2) * 10) / 10,
        weightKg: Math.round((45 + rand() * 40) * 10) / 10,
        diagnosis: pick(DIAGNOSES),
        clinicalNotes: "Examined. Advised rest and plenty of fluids. Review if symptoms persist.",
        followUpDate: followUp,
        startedAt: startsAt,
        completedAt: new Date(startsAt.getTime() + 12 * 60000),
      },
    });
    const items = [pick(MEDICINES), pick(MEDICINES)].filter((m, i, arr) => arr.findIndex((x) => x.medicineName === m.medicineName) === i);
    const corrected = chance(0.04); // a few visits show the correction workflow: v1 superseded by v2
    const v1 = await db.prescription.create({
      data: {
        clinicId: clinic.id,
        consultationId: consultation.id,
        doctorId,
        patientId,
        version: 1,
        status: corrected ? "SUPERSEDED" : "ISSUED",
        issuedAt: consultation.completedAt,
        advice: "Drink plenty of water. Rest well.",
        followUpDate: followUp,
        items: { create: items.map((m, i) => ({ ...m, sortOrder: i })) },
      },
    });
    if (corrected) {
      await db.prescription.create({
        data: {
          clinicId: clinic.id,
          consultationId: consultation.id,
          doctorId,
          patientId,
          version: 2,
          status: "ISSUED",
          supersedesId: v1.id,
          issuedAt: new Date((consultation.completedAt ?? startsAt).getTime() + 20 * 60000),
          advice: "Drink plenty of water. Rest well. (Dose corrected)",
          followUpDate: followUp,
          items: { create: items.map((m, i) => ({ ...m, durationDays: m.durationDays + 2, sortOrder: i })) },
        },
      });
    }
    counts.consultations++;
    if (billing === "none") return;

    invoiceSeq++;
    const lines: { kind: "CONSULTATION" | "PROCEDURE"; description: string; quantity: number; unitPrice: number }[] = [
      { kind: "CONSULTATION", description: "Consultation fee", quantity: 1, unitPrice: feeRupees * 100 },
    ];
    if (chance(0.2)) lines.push({ kind: "PROCEDURE", description: pick(["Dressing", "Nebulisation", "ECG"]), quantity: 1, unitPrice: pick([150, 250, 300]) * 100 });
    const subtotal = lines.reduce((t, l) => t + l.quantity * l.unitPrice, 0);
    const discount = chance(0.1) ? 5000 : 0;
    const total = subtotal - discount;
    const r = rand();
    const paidAmount = r < 0.78 ? total : r < 0.86 ? Math.round(total / 2) : 0;
    const invoice = await db.invoice.create({
      data: {
        clinicId: clinic.id,
        invoiceNumber: `INV-${opts.clinic.code}-${String(invoiceSeq).padStart(6, "0")}`,
        patientId,
        appointmentId,
        subtotal,
        discount,
        total,
        amountPaid: paidAmount,
        status: paidAmount === 0 ? "UNPAID" : paidAmount < total ? "PARTIALLY_PAID" : "PAID",
        issuedAt: consultation.completedAt ?? startsAt,
        createdById: staffId,
        items: { create: lines.map((l, i) => ({ ...l, clinicId: clinic.id, amount: l.quantity * l.unitPrice, sortOrder: i })) },
      },
    });
    if (paidAmount > 0) {
      await db.payment.create({
        data: {
          clinicId: clinic.id,
          invoiceId: invoice.id,
          amount: paidAmount,
          method: pick(["CASH", "UPI", "UPI", "CARD"] as const),
          reference: chance(0.5) ? `UPI${Math.floor(rand() * 1e9)}` : null,
          receivedById: staffId,
          paidAt: invoice.issuedAt,
        },
      });
    }
    counts.invoices++;
  }

  // WhatsApp conversations (data only in Phase 1).
  for (const [i, p] of patients.filter((x) => x.whatsappConsent).slice(0, 4).entries()) {
    const conv = await db.whatsAppConversation.create({
      data: {
        clinicId: clinic.id,
        patientId: p.id,
        waPhone: `+91${p.mobile}`,
        status: i === 0 ? "HANDOFF_REQUESTED" : "BOT",
        lastMessageAt: new Date(now.getTime() - i * 3600000),
      },
    });
    const msgs: Prisma.WhatsAppMessageCreateManyInput[] = [
      { clinicId: clinic.id, conversationId: conv.id, direction: "INBOUND", sender: "PATIENT", body: "Hi, I want to book an appointment.", status: "RECEIVED" },
      { clinicId: clinic.id, conversationId: conv.id, direction: "OUTBOUND", sender: "BOT", body: "Namaste! Please choose a doctor: 1) General Physician 2) Pediatrician 3) Dermatologist", status: "DELIVERED" },
    ];
    if (i === 0) {
      msgs.push({ clinicId: clinic.id, conversationId: conv.id, direction: "INBOUND", sender: "PATIENT", body: "Talk to clinic", status: "RECEIVED" });
    }
    await db.whatsAppMessage.createMany({ data: msgs });
  }

  await db.auditLog.createMany({
    data: [
      { clinicId: clinic.id, actorId: admin.id, action: "clinic.seed", entityType: "Clinic", entityId: clinic.id, metadata: JSON.stringify({ note: "Demo data created" }) },
    ],
  });

  return { clinic, counts, patients: patients.length };
}

async function main() {
  console.log("Seeding demo data (all fictional)...");
  await wipe();
  const passwordHash = await hashPassword(DEMO_PASSWORD);

  const sanjeevani = await seedClinic({
    clinic: {
      name: "Sanjeevani Family Clinic",
      code: "SFC",
      phone: "9800000101",
      email: "hello@sanjeevani-clinic.test",
      addressLine: "12, Lotus Plaza, Paud Road",
      city: "Pune",
      state: "Maharashtra",
      pincode: "411038",
      gstin: "27ABCDE1234F1Z5",
    },
    admin: { name: "Meera Kulkarni", email: "admin@sanjeevani.test" },
    receptionist: { name: "Pooja Shinde", email: "reception@sanjeevani.test" },
    doctors: [
      { name: "Dr. Arjun Deshpande", email: "dr.arjun@sanjeevani.test", specialization: "General Physician", qualification: "MBBS, MD (Medicine)", feeRupees: 500, slot: 15, days: [1, 2, 3, 4, 5, 6], windows: [{ startTime: "10:00", endTime: "13:00" }, { startTime: "17:00", endTime: "20:00" }] },
      { name: "Dr. Kavya Iyer", email: "dr.kavya@sanjeevani.test", specialization: "Pediatrician", qualification: "MBBS, DCH", feeRupees: 600, slot: 20, days: [1, 2, 3, 4, 5], windows: [{ startTime: "09:30", endTime: "13:30" }], leaveInDays: 3 },
      { name: "Dr. Rohan Mehta", email: "dr.rohan@sanjeevani.test", specialization: "Dermatologist", qualification: "MBBS, MD (Dermatology)", feeRupees: 800, slot: 30, days: [0, 2, 4, 6], windows: [{ startTime: "11:00", endTime: "15:00" }] },
    ],
    patientCount: 48,
    passwordHash,
    city: "Pune",
    areas: AREAS,
  });

  // A second clinic proves tenant isolation: none of its data is visible to Sanjeevani users.
  const arogya = await seedClinic({
    clinic: { name: "Arogya Care Clinic", code: "ACC", phone: "9800000202", city: "Jaipur", state: "Rajasthan", pincode: "302001", addressLine: "5, MI Road" },
    admin: { name: "Sunil Rathore", email: "admin@arogya.test" },
    doctors: [
      { name: "Dr. Neha Joshi", email: "dr.neha@arogya.test", specialization: "General Physician", qualification: "MBBS", feeRupees: 400, slot: 15, days: [1, 2, 3, 4, 5, 6], windows: [{ startTime: "10:00", endTime: "14:00" }] },
    ],
    patientCount: 12,
    passwordHash,
    city: "Jaipur",
    areas: ["Malviya Nagar", "Vaishali Nagar", "C-Scheme", "Mansarovar"],
  });

  console.log(`Sanjeevani: ${sanjeevani.patients} patients, ${sanjeevani.counts.appointments} appointments, ${sanjeevani.counts.invoices} invoices`);
  console.log(`Arogya:     ${arogya.patients} patients, ${arogya.counts.appointments} appointments`);
  console.log(`Demo password for every user: ${DEMO_PASSWORD}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
