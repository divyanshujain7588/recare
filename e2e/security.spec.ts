import { expect, test } from "@playwright/test";
import { e2eDb, signedIn, simulatorAs } from "./helpers";

test.describe("access control", () => {
  test("prescription PDFs are doctor-only; invoices are staff-only", async ({ browser, request }) => {
    const db = e2eDb();
    const rx = await db.prescription.findFirstOrThrow({ where: { status: "ISSUED", doctor: { user: { email: "dr.arjun@sanjeevani.test" } } } });
    const inv = await db.invoice.findFirstOrThrow();
    await db.$disconnect();

    expect((await request.get(`/api/prescriptions/${rx.id}/pdf`)).status()).toBe(401);
    const reception = await signedIn(browser, "reception");
    expect((await reception.request.get(`/api/prescriptions/${rx.id}/pdf`)).status()).toBe(403);
    expect((await reception.request.get(`/api/invoices/${inv.id}/pdf`)).status()).toBe(200);
    const doctor = await signedIn(browser, "doctor");
    expect((await doctor.request.get(`/api/prescriptions/${rx.id}/pdf`)).status()).toBe(200);
    expect((await doctor.request.get(`/api/invoices/${inv.id}/pdf`)).status()).toBe(403);
  });

  test("each role stays in its own panel", async ({ browser }) => {
    const reception = await signedIn(browser, "reception");
    await reception.goto("/doctor/consultations/anything");
    await expect(reception).toHaveURL(/\/clinic\/dashboard/);
    await reception.goto("/clinic/reports");
    await expect(reception).toHaveURL(/\/clinic\/dashboard/); // admin only
    const doctor = await signedIn(browser, "doctor");
    await doctor.goto("/clinic/billing");
    await expect(doctor).toHaveURL(/\/doctor\/dashboard/);
  });

  test("reception never sees the escalated medical question", async ({ browser }) => {
    // "Doctor answers on WhatsApp" is an extra feature: switch it on for this test.
    const db = e2eDb();
    await db.clinic.updateMany({ data: { enabledFeatures: "doctorEscalation" } });
    try {
      const reception = await signedIn(browser, "reception");
      await reception.goto("/clinic/inbox?status=ESCALATED");
      await reception.getByRole("listitem").first().getByRole("link").click();
      await expect(reception.getByText(/Medical message\. Visible only to the doctor/).first()).toBeVisible();
      await expect(reception.getByText(/mild fever on day 3/)).toHaveCount(0);

      const doctor = await signedIn(browser, "doctor");
      await doctor.goto("/doctor/messages");
      await expect(doctor.getByText(/mild fever on day 3/)).toBeVisible();
    } finally {
      await db.clinic.updateMany({ data: { enabledFeatures: "" } });
      await db.$disconnect();
    }
  });

  test("simulator documents only open from the patient's own chat", async ({ browser }) => {
    const db = e2eDb();
    const docMsg = await db.whatsAppMessage.findFirstOrThrow({ where: { attachmentType: "PRESCRIPTION" }, include: { conversation: { include: { patient: true } } } });
    const someoneElse = await db.patient.findFirstOrThrow({ where: { id: { not: docMsg.conversation.patientId! }, whatsappConsent: true } });
    await db.$disconnect();

    const anonymous = await browser.newContext();
    expect((await anonymous.request.get(`/api/demo/whatsapp/documents/${docMsg.id}`)).status()).toBe(401);
    const other = await simulatorAs(browser, someoneElse.fullName);
    expect((await other.request.get(`/api/demo/whatsapp/documents/${docMsg.id}`)).status()).toBe(404);
    const owner = await simulatorAs(browser, docMsg.conversation.patient!.fullName);
    expect((await owner.request.get(`/api/demo/whatsapp/documents/${docMsg.id}`)).status()).toBe(200);
  });
});

test.describe("booking rules and consent", () => {
  test("reception cannot book a doctor on leave", async ({ browser }) => {
    const db = e2eDb();
    const leave = await db.doctorLeave.findFirstOrThrow();
    await db.$disconnect();
    const reception = await signedIn(browser, "reception");
    await reception.goto("/clinic/appointments?new=1");
    const dialog = reception.getByRole("dialog");
    await dialog.getByRole("combobox").filter({ hasText: "Select doctor" }).click();
    await reception.getByRole("option", { name: /Dr\. Kavya Iyer/ }).click();
    await dialog.locator("#appt-date").fill(leave.date);
    await expect(dialog.getByText("The doctor is on leave on this day.")).toBeVisible();
  });

  test("STOP opts the patient out and START opts them back in", async ({ browser }) => {
    const sim = await simulatorAs(browser, "Asha Pawar");
    await sim.getByRole("group", { name: "Quick replies" }).getByRole("button", { name: "STOP" }).click();
    await expect(sim.getByText(/Unsubscribed \(STOP\)/)).toBeVisible();
    await sim.getByRole("group", { name: "Quick replies" }).getByRole("button", { name: "Book appointment" }).click();
    await expect(sim.getByText(/Reply START to subscribe again/).last()).toBeVisible();
    await sim.getByRole("group", { name: "Quick replies" }).getByRole("button", { name: "START" }).click();
    await expect(sim.getByText(/Welcome back!/)).toBeVisible();
    await expect(sim.getByText(/Unsubscribed \(STOP\)/)).toHaveCount(0);
  });

  test("emergency words get the 112 disclaimer", async ({ browser }) => {
    const sim = await simulatorAs(browser, "Asha Pawar");
    await sim.getByLabel("Message").fill("my father has chest pain");
    await sim.getByRole("button", { name: "Send" }).click();
    await expect(sim.getByText(/call 112/).last()).toBeVisible();
  });
});
