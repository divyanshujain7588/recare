import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { formatPaise } from "@/lib/format";
import { addDays, formatDate, formatDateKey, formatDateTime, formatTimeKey, toDateKey } from "@/lib/time";
import { cancelAppointment, createAppointment, getAvailableSlots, rescheduleAppointment } from "@/server/services/appointments";
import { audit, systemActor } from "@/server/services/context";
import { clinicHas } from "@/server/services/plan";
import { ensureConversation, getProvider, toE164 } from "@/server/notifications/provider";
import { BOT_TEXT, EMERGENCY_WORDS, MAIN_MENU, type Button } from "@/server/notifications/templates";

/**
 * Deterministic, menu-based WhatsApp bot. No AI, no medical advice.
 * It acts for the patient who owns the conversation and books through the same services as reception
 * (with a "system" actor), so bookings show up in both panels immediately.
 */

type BotState = {
  flow: "book" | "reschedule" | "cancel" | "feedback" | null;
  step?: string;
  data: Record<string, string>;
};

const EMPTY: BotState = { flow: null, data: {} };
const HUMAN_STATUSES = ["HANDOFF_REQUESTED", "WITH_STAFF", "ESCALATED"] as const;
const MAX_BUTTONS = 10;

type Ctx = {
  clinicId: string;
  clinicName: string;
  emergencyMessage: string;
  patient: { id: string; fullName: string; mobile: string; whatsappConsent: boolean; whatsappOptOutAt: Date | null };
  conversation: { id: string; status: string; clinicalTopic: boolean; botState: string | null };
};

export type InboundInput = { text?: string; buttonId?: string; buttonTitle?: string };

// ─── messaging helpers ──────────────────────────────────────────────────

async function reply(
  ctx: Ctx,
  body: string,
  buttons: Button[] = [],
  opts: { confidential?: boolean; attachment?: { type: "PRESCRIPTION" | "INVOICE"; id: string } } = {},
) {
  await getProvider().send({
    clinicId: ctx.clinicId,
    patientId: ctx.patient.id,
    to: toE164(ctx.patient.mobile),
    body,
    buttons: buttons.slice(0, MAX_BUTTONS),
    sender: "BOT",
    confidential: opts.confidential,
    attachment: opts.attachment ?? null,
  });
}

const menuButton: Button = { id: "menu", title: "Main menu" };

async function showMenu(ctx: Ctx, intro?: string) {
  await setState(ctx, EMPTY);
  await reply(ctx, intro ?? BOT_TEXT.menu(ctx.clinicName), MAIN_MENU);
}

async function setState(ctx: Ctx, state: BotState, extra: Prisma.WhatsAppConversationUpdateInput = {}) {
  ctx.conversation.botState = JSON.stringify(state);
  await db.whatsAppConversation.update({ where: { id: ctx.conversation.id }, data: { botState: ctx.conversation.botState, ...extra } });
}

function getState(ctx: Ctx): BotState {
  try {
    return ctx.conversation.botState ? (JSON.parse(ctx.conversation.botState) as BotState) : EMPTY;
  } catch {
    return EMPTY;
  }
}

async function expired(ctx: Ctx) {
  await showMenu(ctx, "That option has expired. Let's start again.");
}

// ─── entry point ────────────────────────────────────────────────────────

export async function handleInbound(clinicId: string, patientId: string, input: InboundInput) {
  const text = (input.text ?? "").trim();
  if (!text && !input.buttonId) return;

  const [clinic, patient] = await Promise.all([
    db.clinic.findUniqueOrThrow({ where: { id: clinicId }, select: { name: true, emergencyMessage: true } }),
    db.patient.findFirstOrThrow({
      where: { id: patientId, clinicId },
      select: { id: true, fullName: true, mobile: true, whatsappConsent: true, whatsappOptOutAt: true },
    }),
  ]);
  const conversation = await ensureConversation(db, clinicId, patientId);
  const ctx: Ctx = {
    clinicId,
    clinicName: clinic.name,
    emergencyMessage: clinic.emergencyMessage,
    patient,
    conversation: { id: conversation.id, status: conversation.status, clinicalTopic: conversation.clinicalTopic, botState: conversation.botState },
  };
  const inHumanMode = (HUMAN_STATUSES as readonly string[]).includes(ctx.conversation.status);

  // Record the inbound message. Messages in a clinical thread are confidential (doctor-only).
  const now = new Date();
  await db.whatsAppMessage.create({
    data: {
      clinicId,
      conversationId: conversation.id,
      direction: "INBOUND",
      sender: "PATIENT",
      body: text || input.buttonTitle || input.buttonId || "",
      buttonId: input.buttonId ?? null,
      confidential: inHumanMode && ctx.conversation.clinicalTopic && !input.buttonId,
      status: "RECEIVED",
      createdAt: now,
    },
  });
  await db.whatsAppConversation.update({ where: { id: conversation.id }, data: { lastMessageAt: now } });

  const lower = text.toLowerCase();

  // Consent keywords work in every state.
  if (["stop", "unsubscribe", "stop all"].includes(lower)) return optOut(ctx);
  if (["start", "subscribe", "unstop"].includes(lower)) return optIn(ctx);
  if (patient.whatsappOptOutAt && !patient.whatsappConsent) {
    await reply(ctx, BOT_TEXT.stillOptedOut);
    return;
  }

  // Emergency: always answer with the configured disclaimer. Never assess symptoms.
  if (lower && EMERGENCY_WORDS.some((w) => lower.includes(w))) {
    await reply(ctx, `🚨 ${ctx.emergencyMessage}`, [{ id: "m:talk", title: "Talk to clinic" }, menuButton]);
    return;
  }

  const id = input.buttonId ?? "";
  const wantsMenu = id === "menu" || ["menu", "main menu"].includes(lower) || (!inHumanMode && ["hi", "hello", "hey", "namaste", "0"].includes(lower));
  if (wantsMenu) {
    if (inHumanMode) {
      await db.whatsAppConversation.update({ where: { id: conversation.id }, data: { status: "BOT", clinicalTopic: false } });
      ctx.conversation.status = "BOT";
    }
    return showMenu(ctx);
  }

  // In a human conversation, typed messages go to the clinic; the bot stays quiet.
  if (inHumanMode && !id) return;

  if (id) return routeButton(ctx, id);

  // Free text inside a flow.
  const state = getState(ctx);
  if (state.flow === "feedback" && state.step === "comment") return saveFeedback(ctx, state, text);

  // Number shortcuts for the main menu.
  const n = Number(lower);
  if (Number.isInteger(n) && n >= 1 && n <= MAIN_MENU.length) return routeButton(ctx, MAIN_MENU[n - 1]!.id);

  await reply(ctx, BOT_TEXT.noAdvice, MAIN_MENU);
}

async function optOut(ctx: Ctx) {
  await db.patient.update({ where: { id: ctx.patient.id }, data: { whatsappConsent: false, whatsappOptOutAt: new Date() } });
  // Anything still queued for this patient is skipped.
  await db.notification.updateMany({
    where: { patientId: ctx.patient.id, status: "PENDING" },
    data: { status: "SKIPPED", lastError: "Patient opted out (STOP)" },
  });
  await setState(ctx, EMPTY);
  await audit(db, systemActor(ctx.clinicId), "whatsapp.optOut", "Patient", ctx.patient.id);
  await reply(ctx, BOT_TEXT.optedOut);
}

async function optIn(ctx: Ctx) {
  await db.patient.update({
    where: { id: ctx.patient.id },
    data: { whatsappConsent: true, whatsappConsentAt: new Date(), whatsappOptOutAt: null },
  });
  ctx.patient.whatsappConsent = true;
  ctx.patient.whatsappOptOutAt = null;
  await audit(db, systemActor(ctx.clinicId), "whatsapp.optIn", "Patient", ctx.patient.id);
  await showMenu(ctx, BOT_TEXT.optedIn);
}

// ─── button router ──────────────────────────────────────────────────────

async function routeButton(ctx: Ctx, id: string) {
  const [a, b, c, d] = id.split(":");
  switch (`${a}:${b ?? ""}`) {
    case "m:book":
      return chooseDoctor(ctx);
    case "m:upcoming":
      return showUpcoming(ctx);
    case "m:reschedule":
      return pickAppointment(ctx, "reschedule");
    case "m:cancel":
      return pickAppointment(ctx, "cancel");
    case "m:bills":
      return showBills(ctx);
    case "m:rx":
      return showPrescriptions(ctx);
    case "m:talk":
      if (!(await clinicHas(ctx.clinicId, "doctorEscalation"))) return startTalk(ctx, false);
      return reply(ctx, "What would you like to talk about?", [
        { id: "talk:admin", title: "Appointments or bills" },
        { id: "talk:medical", title: "Question for my doctor" },
        menuButton,
      ]);
    case "m:feedback":
      return askRating(ctx, "");
    case "talk:admin":
      return startTalk(ctx, false);
    case "talk:medical":
      return startTalk(ctx, await clinicHas(ctx.clinicId, "doctorEscalation"));
    case "bk:doc":
      await setState(ctx, { flow: "book", data: { doctorId: c ?? "" } });
      return chooseDate(ctx, "bk");
    case "fu:book": {
      await setState(ctx, { flow: "book", data: { doctorId: c ?? "", followUpOfId: d ?? "" } });
      return chooseDate(ctx, "bk");
    }
    case "bk:date":
    case "rs:date":
      return chooseTime(ctx, a as "bk" | "rs", c ?? "");
    case "bk:time":
      return chooseType(ctx, `${c}:${d}`);
    case "bk:type":
      return confirmBooking(ctx, c as "IN_PERSON" | "VIDEO");
    case "bk:confirm":
      return book(ctx);
    case "rs:appt":
      return startReschedule(ctx, c ?? "");
    case "rs:time":
      return confirmReschedule(ctx, `${c}:${d}`);
    case "rs:confirm":
      return reschedule(ctx);
    case "cx:appt":
      return confirmCancel(ctx, c ?? "");
    case "cx:confirm":
      return cancel(ctx, c ?? "");
    case "ap:confirm":
      return patientConfirm(ctx, c ?? "");
    case `bill:${b}`:
      return sendBill(ctx, b ?? "");
    case `rx:${b}`:
      return sendPrescription(ctx, b ?? "");
    case "fb:start":
      return askRating(ctx, c ?? "");
    case "fb:rate":
      return askComment(ctx, Number(c), d ?? "");
    case "fb:skip":
      return saveFeedback(ctx, getState(ctx), "");
    default:
      return reply(ctx, BOT_TEXT.noAdvice, MAIN_MENU);
  }
}

// ─── booking ────────────────────────────────────────────────────────────

async function chooseDoctor(ctx: Ctx) {
  const doctors = await db.doctorProfile.findMany({
    where: { clinicId: ctx.clinicId, user: { isActive: true } },
    select: { id: true, specialization: true, user: { select: { name: true } } },
    orderBy: { user: { name: "asc" } },
  });
  await setState(ctx, { flow: "book", data: {} });
  await reply(
    ctx,
    "Which doctor would you like to see?",
    [...doctors.map((d) => ({ id: `bk:doc:${d.id}`, title: `${d.user.name} (${d.specialization})` })), menuButton],
  );
}

async function freeDays(ctx: Ctx, doctorId: string, excludeAppointmentId?: string) {
  const actor = systemActor(ctx.clinicId);
  const days: { date: string; free: number }[] = [];
  for (let i = 0; i < 10 && days.length < 6; i++) {
    const date = addDays(toDateKey(), i);
    try {
      const { slots } = await getAvailableSlots(actor, { doctorId, date, excludeAppointmentId });
      const free = slots.filter((s) => s.available).length;
      if (free) days.push({ date, free });
    } catch {
      return [];
    }
  }
  return days;
}

async function chooseDate(ctx: Ctx, prefix: "bk" | "rs") {
  const state = getState(ctx);
  const doctorId = state.data.doctorId;
  if (!doctorId) return expired(ctx);
  const days = await freeDays(ctx, doctorId, state.data.appointmentId);
  if (!days.length) {
    await reply(ctx, "Sorry, there are no free slots in the next few days. Please choose another doctor or talk to the clinic.", [
      { id: "m:book", title: "Choose another doctor" },
      { id: "m:talk", title: "Talk to clinic" },
      menuButton,
    ]);
    return;
  }
  await reply(ctx, "Choose a date:", [
    ...days.map((d) => ({ id: `${prefix}:date:${d.date}`, title: `${d.date === toDateKey() ? "Today" : formatDateKey(d.date)} · ${d.free} free` })),
    menuButton,
  ]);
}

async function chooseTime(ctx: Ctx, prefix: "bk" | "rs", date: string) {
  const state = getState(ctx);
  if (state.flow !== (prefix === "bk" ? "book" : "reschedule") || !state.data.doctorId) return expired(ctx);
  const { slots } = await getAvailableSlots(systemActor(ctx.clinicId), {
    doctorId: state.data.doctorId,
    date,
    excludeAppointmentId: state.data.appointmentId,
  });
  const free = slots.filter((s) => s.available).slice(0, MAX_BUTTONS - 1);
  if (!free.length) return chooseDate(ctx, prefix);
  await setState(ctx, { ...state, data: { ...state.data, date } });
  await reply(ctx, `Available times on ${formatDateKey(date)}:`, [
    ...free.map((s) => ({ id: `${prefix}:time:${s.time}`, title: formatTimeKey(s.time) })),
    menuButton,
  ]);
}

async function chooseType(ctx: Ctx, time: string) {
  const state = getState(ctx);
  if (state.flow !== "book" || !state.data.date) return expired(ctx);
  const doctor = await db.doctorProfile.findFirst({
    where: { id: state.data.doctorId, clinicId: ctx.clinicId },
    select: { isAvailableOnline: true },
  });
  await setState(ctx, { ...state, data: { ...state.data, time } });
  if (!doctor?.isAvailableOnline || state.data.followUpOfId || !(await clinicHas(ctx.clinicId, "onlineConsult"))) {
    return confirmBooking(ctx, "IN_PERSON");
  }
  await reply(ctx, "How would you like to consult?", [
    { id: "bk:type:IN_PERSON", title: "Visit the clinic" },
    { id: "bk:type:VIDEO", title: "Video call" },
    menuButton,
  ]);
}

async function confirmBooking(ctx: Ctx, type: "IN_PERSON" | "VIDEO") {
  const state = getState(ctx);
  if (state.flow !== "book" || !state.data.time) return expired(ctx);
  const doctor = await db.doctorProfile.findFirst({
    where: { id: state.data.doctorId, clinicId: ctx.clinicId },
    select: { user: { select: { name: true } } },
  });
  if (!doctor) return expired(ctx);
  await setState(ctx, { ...state, data: { ...state.data, type } });
  await reply(
    ctx,
    `Please confirm:\n${doctor.user.name}\n${formatDateKey(state.data.date!)}, ${formatTimeKey(state.data.time)}\n${type === "VIDEO" ? "Video call" : "At the clinic"}`,
    [{ id: "bk:confirm", title: "Confirm booking" }, { id: `bk:date:${state.data.date}`, title: "Pick another time" }, menuButton],
  );
}

async function book(ctx: Ctx) {
  const state = getState(ctx);
  if (state.flow !== "book" || !state.data.time || !state.data.type) return expired(ctx);
  try {
    const appt = await createAppointment(
      systemActor(ctx.clinicId),
      {
        patientId: ctx.patient.id,
        doctorId: state.data.doctorId,
        date: state.data.date,
        time: state.data.time,
        type: state.data.type === "VIDEO" ? "ONLINE" : "IN_PERSON",
        onlineMode: state.data.type === "VIDEO" ? "VIDEO" : undefined,
        reason: state.data.followUpOfId ? "Follow-up visit" : "Booked on WhatsApp",
        followUpOfId: state.data.followUpOfId || undefined,
      },
      { source: "WHATSAPP", notify: false },
    );
    const doctor = await db.doctorProfile.findUniqueOrThrow({ where: { id: state.data.doctorId }, select: { user: { select: { name: true } } } });
    await setState(ctx, EMPTY);
    await reply(
      ctx,
      `✅ Booked! Your appointment with ${doctor.user.name} is on ${formatDateTime(appt!.startsAt)}.${
        state.data.type === "VIDEO" ? " The clinic will share the video link before the visit." : " Please arrive 10 minutes early and check in at reception."
      }`,
      [{ id: "m:upcoming", title: "My appointments" }, menuButton],
    );
  } catch (err) {
    if (err instanceof AppError) {
      await reply(ctx, `Sorry, ${err.message.charAt(0).toLowerCase()}${err.message.slice(1)}`);
      return chooseTime(ctx, "bk", state.data.date!);
    }
    throw err;
  }
}

// ─── appointments: view, reschedule, cancel, confirm ────────────────────

async function upcoming(ctx: Ctx, statuses: ("BOOKED" | "CHECKED_IN" | "WAITING")[]) {
  return db.appointment.findMany({
    where: { clinicId: ctx.clinicId, patientId: ctx.patient.id, status: { in: statuses }, startsAt: { gte: new Date(Date.now() - 2 * 3600_000) } },
    select: { id: true, startsAt: true, type: true, status: true, doctorId: true, doctor: { select: { user: { select: { name: true } } } } },
    orderBy: { startsAt: "asc" },
    take: 8,
  });
}

async function showUpcoming(ctx: Ctx) {
  const list = await upcoming(ctx, ["BOOKED", "CHECKED_IN", "WAITING"]);
  if (!list.length) {
    await reply(ctx, "You have no upcoming appointments.", [{ id: "m:book", title: "Book appointment" }, menuButton]);
    return;
  }
  const lines = list.map((a) => `• ${formatDateTime(a.startsAt)} with ${a.doctor.user.name}${a.type === "ONLINE" ? " (video)" : ""}`);
  await reply(ctx, `Your upcoming appointments:\n${lines.join("\n")}`, [
    { id: "m:reschedule", title: "Reschedule" },
    { id: "m:cancel", title: "Cancel one" },
    menuButton,
  ]);
}

async function pickAppointment(ctx: Ctx, flow: "reschedule" | "cancel") {
  const list = (await upcoming(ctx, ["BOOKED"])).filter((a) => a.startsAt > new Date());
  if (!list.length) {
    await reply(ctx, "You have no upcoming appointments to change.", [{ id: "m:book", title: "Book appointment" }, menuButton]);
    return;
  }
  const prefix = flow === "reschedule" ? "rs" : "cx";
  await reply(ctx, `Which appointment do you want to ${flow}?`, [
    ...list.map((a) => ({ id: `${prefix}:appt:${a.id}`, title: `${formatDateTime(a.startsAt)} · ${a.doctor.user.name}` })),
    menuButton,
  ]);
}

/** Loads one of this patient's own booked future appointments. Never another patient's. */
async function ownBooked(ctx: Ctx, appointmentId: string) {
  return db.appointment.findFirst({
    where: { id: appointmentId, clinicId: ctx.clinicId, patientId: ctx.patient.id, status: "BOOKED", startsAt: { gt: new Date() } },
    select: { id: true, startsAt: true, doctorId: true, doctor: { select: { user: { select: { name: true } } } } },
  });
}

async function startReschedule(ctx: Ctx, appointmentId: string) {
  const appt = await ownBooked(ctx, appointmentId);
  if (!appt) {
    await reply(ctx, "This appointment can no longer be changed.", [menuButton]);
    return;
  }
  await setState(ctx, { flow: "reschedule", data: { appointmentId: appt.id, doctorId: appt.doctorId } });
  return chooseDate(ctx, "rs");
}

async function confirmReschedule(ctx: Ctx, time: string) {
  const state = getState(ctx);
  if (state.flow !== "reschedule" || !state.data.date) return expired(ctx);
  await setState(ctx, { ...state, data: { ...state.data, time } });
  await reply(ctx, `Move your appointment to ${formatDateKey(state.data.date)}, ${formatTimeKey(time)}?`, [
    { id: "rs:confirm", title: "Yes, reschedule" },
    { id: `rs:date:${state.data.date}`, title: "Pick another time" },
    menuButton,
  ]);
}

async function reschedule(ctx: Ctx) {
  const state = getState(ctx);
  if (state.flow !== "reschedule" || !state.data.time) return expired(ctx);
  if (!(await ownBooked(ctx, state.data.appointmentId!))) return expired(ctx);
  try {
    const res = await rescheduleAppointment(
      systemActor(ctx.clinicId),
      { appointmentId: state.data.appointmentId, date: state.data.date, time: state.data.time },
      { notify: false },
    );
    await setState(ctx, EMPTY);
    await reply(ctx, `✅ Done. Your appointment is now on ${formatDateTime(res!.startsAt)}.`, [{ id: "m:upcoming", title: "My appointments" }, menuButton]);
  } catch (err) {
    if (err instanceof AppError) {
      await reply(ctx, `Sorry, ${err.message.charAt(0).toLowerCase()}${err.message.slice(1)}`);
      return chooseTime(ctx, "rs", state.data.date!);
    }
    throw err;
  }
}

async function confirmCancel(ctx: Ctx, appointmentId: string) {
  const appt = await ownBooked(ctx, appointmentId);
  if (!appt) {
    await reply(ctx, "This appointment can no longer be cancelled here. Please talk to the clinic.", [{ id: "m:talk", title: "Talk to clinic" }, menuButton]);
    return;
  }
  await reply(ctx, `Cancel your appointment with ${appt.doctor.user.name} on ${formatDateTime(appt.startsAt)}?`, [
    { id: `cx:confirm:${appt.id}`, title: "Yes, cancel it" },
    { id: "menu", title: "No, keep it" },
  ]);
}

async function cancel(ctx: Ctx, appointmentId: string) {
  const appt = await ownBooked(ctx, appointmentId);
  if (!appt) return expired(ctx);
  await cancelAppointment(systemActor(ctx.clinicId), { appointmentId: appt.id, reason: "Cancelled by the patient on WhatsApp" }, { notify: false });
  await setState(ctx, EMPTY);
  await reply(ctx, "Your appointment has been cancelled.", [{ id: "m:book", title: "Book again" }, menuButton]);
}

async function patientConfirm(ctx: Ctx, appointmentId: string) {
  const appt = await ownBooked(ctx, appointmentId);
  if (!appt) {
    await reply(ctx, "This appointment is no longer active.", [menuButton]);
    return;
  }
  await db.appointment.update({ where: { id: appt.id }, data: { patientConfirmedAt: new Date() } });
  await audit(db, systemActor(ctx.clinicId), "appointment.patientConfirm", "Appointment", appt.id);
  await reply(ctx, `Thank you! See you on ${formatDateTime(appt.startsAt)}.`, [menuButton]);
}

// ─── bills and prescriptions (own records only) ─────────────────────────

async function showBills(ctx: Ctx) {
  const invoices = await db.invoice.findMany({
    where: { clinicId: ctx.clinicId, patientId: ctx.patient.id, status: { not: "CANCELLED" } },
    select: { id: true, invoiceNumber: true, total: true, amountPaid: true, issuedAt: true },
    orderBy: { issuedAt: "desc" },
    take: 5,
  });
  if (!invoices.length) {
    await reply(ctx, "You have no bills yet.", [menuButton]);
    return;
  }
  const lines = invoices.map(
    (i) => `• ${i.invoiceNumber} · ${formatDate(i.issuedAt)} · ${formatPaise(i.total)} · ${i.amountPaid >= i.total ? "Paid" : `Due ${formatPaise(i.total - i.amountPaid)}`}`,
  );
  await reply(ctx, `Your recent bills:\n${lines.join("\n")}`, [
    ...invoices.map((i) => ({ id: `bill:${i.id}`, title: `View ${i.invoiceNumber}` })),
    menuButton,
  ]);
}

async function sendBill(ctx: Ctx, invoiceId: string) {
  const inv = await db.invoice.findFirst({
    where: { id: invoiceId, clinicId: ctx.clinicId, patientId: ctx.patient.id },
    select: { id: true, invoiceNumber: true, total: true, amountPaid: true },
  });
  if (!inv) return expired(ctx);
  await reply(ctx, `Bill ${inv.invoiceNumber}: ${formatPaise(inv.total)}, paid ${formatPaise(inv.amountPaid)}.`, [{ id: "m:bills", title: "My bills" }, menuButton], {
    attachment: { type: "INVOICE", id: inv.id },
  });
}

async function showPrescriptions(ctx: Ctx) {
  const list = await db.prescription.findMany({
    where: { clinicId: ctx.clinicId, patientId: ctx.patient.id, status: "ISSUED" },
    select: { id: true, issuedAt: true, doctor: { select: { user: { select: { name: true } } } } },
    orderBy: { issuedAt: "desc" },
    take: 5,
  });
  if (!list.length) {
    await reply(ctx, "You have no prescriptions yet.", [menuButton]);
    return;
  }
  await reply(
    ctx,
    "Your recent prescriptions. Tap one to open it:",
    [...list.map((rx) => ({ id: `rx:${rx.id}`, title: `${formatDate(rx.issuedAt!)} · ${rx.doctor.user.name}` })), menuButton],
    { confidential: true },
  );
}

async function sendPrescription(ctx: Ctx, prescriptionId: string) {
  const rx = await db.prescription.findFirst({
    where: { id: prescriptionId, clinicId: ctx.clinicId, patientId: ctx.patient.id, status: "ISSUED" },
    select: { id: true, version: true, issuedAt: true, doctor: { select: { user: { select: { name: true } } } } },
  });
  if (!rx) return expired(ctx);
  await reply(ctx, `Prescription from ${rx.doctor.user.name}, ${formatDate(rx.issuedAt!)}${rx.version > 1 ? ` (version ${rx.version})` : ""}.`, [{ id: "m:rx", title: "My prescriptions" }, menuButton], {
    confidential: true,
    attachment: { type: "PRESCRIPTION", id: rx.id },
  });
}

// ─── talk to clinic ─────────────────────────────────────────────────────

async function startTalk(ctx: Ctx, clinical: boolean) {
  await setState(ctx, EMPTY, { status: "HANDOFF_REQUESTED", clinicalTopic: clinical, resolvedAt: null });
  ctx.conversation.status = "HANDOFF_REQUESTED";
  await reply(
    ctx,
    clinical
      ? "Please type your question. It will be shared only with your doctor, who will reply here. I can't give medical advice. In an emergency, call 112 or go to the nearest hospital."
      : "Please type your message. Our reception team will reply here during clinic hours.",
    [menuButton],
  );
}

// ─── feedback ───────────────────────────────────────────────────────────

async function askRating(ctx: Ctx, appointmentId: string) {
  if (!(await clinicHas(ctx.clinicId, "feedback"))) {
    await reply(ctx, "Thank you! Feedback is not enabled for this clinic yet.", [menuButton]);
    return;
  }
  const ref = appointmentId || "-";
  await reply(ctx, "How was your visit?", [
    { id: `fb:rate:5:${ref}`, title: "⭐⭐⭐⭐⭐ Excellent" },
    { id: `fb:rate:4:${ref}`, title: "⭐⭐⭐⭐ Good" },
    { id: `fb:rate:3:${ref}`, title: "⭐⭐⭐ Okay" },
    { id: `fb:rate:2:${ref}`, title: "⭐⭐ Poor" },
    { id: `fb:rate:1:${ref}`, title: "⭐ Very poor" },
  ]);
}

async function askComment(ctx: Ctx, rating: number, ref: string) {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return expired(ctx);
  await setState(ctx, { flow: "feedback", step: "comment", data: { rating: String(rating), appointmentId: ref === "-" ? "" : ref } });
  await reply(ctx, "Thank you! Would you like to add a comment? Type it below, or tap Skip.", [{ id: "fb:skip", title: "Skip" }]);
}

async function saveFeedback(ctx: Ctx, state: BotState, comment: string) {
  if (state.flow !== "feedback" || !state.data.rating) return expired(ctx);
  let appointmentId: string | null = null;
  if (state.data.appointmentId) {
    const own = await db.appointment.findFirst({ where: { id: state.data.appointmentId, patientId: ctx.patient.id }, select: { id: true } });
    appointmentId = own?.id ?? null;
  }
  await db.feedback.create({
    data: {
      clinicId: ctx.clinicId,
      patientId: ctx.patient.id,
      appointmentId,
      rating: Number(state.data.rating),
      comment: comment.slice(0, 500) || null,
    },
  });
  await setState(ctx, EMPTY);
  await reply(ctx, "🙏 Thank you for your feedback. It helps us improve.", [menuButton]);
}
