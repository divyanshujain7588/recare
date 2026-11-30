import { expect, test } from "@playwright/test";
import { e2eDb, signedIn, simulatorAs, tap } from "./helpers";

/**
 * The full office demo, in four "windows":
 * patient books on WhatsApp → reception sees it and checks in → doctor calls, consults and issues a prescription
 * → the bill is made automatically → reception collects it from the dashboard → patient receives prescription, bill,
 * payment and thank-you messages
 * → admin runs reminders → patient receives the follow-up reminder.
 */
test("WhatsApp booking to payment, follow-up reminder included", async ({ browser }) => {
  const PATIENT = "Kiran Rao";

  // 1. Patient books through the WhatsApp simulator.
  const sim = await simulatorAs(browser, PATIENT);
  await sim.getByRole("group", { name: "Quick replies" }).getByRole("button", { name: "Book appointment" }).click();
  await tap(sim, /Dr\. Arjun Deshpande/);
  await tap(sim, /^Today ·/);
  await tap(sim, /^\d{1,2}:\d{2} (AM|PM)$/);
  // Online consultations are an extra (off by default), so the bot does not ask clinic-or-online.
  await tap(sim, "Confirm booking");
  await expect(sim.getByText(/✅ Booked! Your appointment with Dr\. Arjun Deshpande/)).toBeVisible();

  // 2. Reception sees the WhatsApp booking and checks the patient in.
  const reception = await signedIn(browser, "reception");
  await reception.goto("/clinic/appointments");
  await expect(reception.getByRole("link", { name: PATIENT })).toBeVisible();
  await reception.goto("/clinic/queue");
  const arriving = reception.getByRole("listitem").filter({ hasText: PATIENT });
  await arriving.getByRole("button", { name: "Check in" }).click();
  await expect(reception.getByText(`${PATIENT} checked in`)).toBeVisible();

  // 3. The doctor sees the waiting patient and runs the consultation.
  const doctor = await signedIn(browser, "doctor");
  await doctor.goto("/doctor/queue");
  await expect(doctor.getByRole("link", { name: PATIENT })).toBeVisible();
  await doctor.getByRole("main").getByRole("button", { name: "Call next patient" }).click();
  await expect(doctor).toHaveURL(/\/doctor\/consultations\//);
  await expect(doctor.getByRole("heading", { name: PATIENT })).toBeVisible();
  await doctor.locator("#c-bloodPressure").fill("118/76");
  await doctor.locator("#c-temperatureC").fill("37.8");
  await doctor.locator("#c-diagnosis").fill("Acute viral fever");
  await doctor.getByRole("button", { name: "7d" }).click();
  await doctor.getByPlaceholder("e.g. Paracetamol 650").fill("Paracetamol 650");
  await doctor.getByPlaceholder("650 mg", { exact: true }).fill("650 mg");
  await doctor.getByPlaceholder("1-0-1", { exact: true }).fill("1-0-1");
  await doctor.getByPlaceholder("5", { exact: true }).fill("3");
  await doctor.getByRole("button", { name: "Issue prescription" }).click();
  await doctor.getByRole("alertdialog").getByRole("button", { name: "Issue" }).click();
  await expect(doctor.getByText("Prescription v1 issued")).toBeVisible();
  await doctor.getByRole("button", { name: "Complete consultation" }).click();
  await doctor.getByRole("alertdialog").getByRole("button", { name: "Complete" }).click();
  await expect(doctor.getByText("Consultation completed")).toBeVisible();

  // The prescription PDF downloads for the doctor.
  const pdfHref = await doctor.getByRole("link", { name: "Download PDF" }).getAttribute("href");
  const pdf = await doctor.request.get(pdfHref!);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");

  // 4. The bill was made when the doctor completed the visit: reception collects it straight from the dashboard.
  await reception.goto("/clinic/dashboard");
  await reception.getByRole("listitem").filter({ hasText: PATIENT }).getByRole("link", { name: /^Collect ₹/ }).click();
  await expect(reception).toHaveURL(/\/clinic\/billing\/.+/);
  await reception.getByRole("button", { name: "Record payment" }).click();
  await expect(reception.getByText("Invoice fully paid")).toBeVisible();
  const invoicePdf = await reception.request.get(await reception.getByRole("link", { name: "Download PDF" }).getAttribute("href") as string);
  expect(invoicePdf.status()).toBe(200);

  // 5. The patient's phone shows the prescription, thank-you, bill and payment messages.
  await expect(sim.getByText(/has issued your prescription/)).toBeVisible();
  await expect(sim.getByText(/Thank you for visiting Sanjeevani Family Clinic/)).toBeVisible();
  await expect(sim.getByText(/Your bill INV-SFC-\d+ for/)).toBeVisible();
  await expect(sim.getByText(/We received .* for bill/)).toBeVisible();
  // The prescription document opens from the patient's own chat.
  const docHref = await sim.getByRole("link", { name: /Prescription\.pdf/ }).first().getAttribute("href");
  const doc = await sim.request.get(docHref!);
  expect(doc.status()).toBe(200);
  expect(doc.headers()["content-type"]).toBe("application/pdf");

  // 6. Admin runs the reminder check; the follow-up (7 days) is treated as due and sent once.
  const admin = await signedIn(browser, "admin");
  await admin.goto("/clinic/notifications");
  await admin.getByRole("button", { name: "Run reminders now" }).click();
  await expect(admin.getByText(/Reminders: \d+ sent/)).toBeVisible();
  await expect(sim.getByText(/Your follow-up visit with Dr\. Arjun Deshpande is due on/)).toBeVisible();

  // Running it again sends nothing new.
  await admin.getByRole("button", { name: "Run reminders now" }).click();
  await expect(admin.getByText("Reminders: 0 sent", { exact: false }).last()).toBeVisible();

  // Both dashboards reflect the visit.
  const db = e2eDb();
  const appt = await db.appointment.findFirstOrThrow({ where: { patient: { fullName: PATIENT } }, include: { invoice: true } });
  expect(appt.status).toBe("COMPLETED");
  expect(appt.source).toBe("WHATSAPP");
  expect(appt.invoice?.status).toBe("PAID");
  await db.$disconnect();
});
