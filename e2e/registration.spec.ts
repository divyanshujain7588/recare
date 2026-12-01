import { expect, test } from "@playwright/test";
import { e2eDb, signedIn } from "./helpers";

/**
 * Voice registration. A real microphone is not available in tests, so the browser's speech recognition is
 * replaced by a fake that "hears" one sentence. Everything after that (parsing, filling, saving) is the real app.
 */
const fakeSpeech = (sentence: string) => `
  navigator.mediaDevices.getUserMedia = async () => ({ getTracks: () => [] });
  window.SpeechRecognition = window.webkitSpeechRecognition = class {
    start() {
      // Says the sentence once; later sessions (the app restarts listening) hear nothing.
      setTimeout(() => {
        if (!window.__said) {
          window.__said = true;
          this.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: ${JSON.stringify(sentence)} } }] });
        }
        this.onend?.();
      }, 50);
    }
    stop() { this.onend?.(); }
    abort() {}
  };
`;

test("reception registers a patient by voice and checks them in", async ({ browser }) => {
  const page = await signedIn(browser, "reception");
  await page.addInitScript(fakeSpeech("start naam ki Neha Kapoor 34 years female mobile 98111 22233 weight 58 kilo height 160 cm second visit follow up 7 din baad save"));
  await page.goto("/clinic/patients");

  await page.getByRole("button", { name: "Speak to register" }).click();
  const added = page.getByRole("status").filter({ hasText: "Neha Kapoor added" });
  await expect(added).toBeVisible();
  await expect(page.getByText(/Heard: .*Neha Kapoor/)).toHaveCount(0); // cleared after saving

  const db = e2eDb();
  try {
    const p = await db.patient.findFirstOrThrow({ where: { fullName: "Neha Kapoor" } });
    expect(p).toMatchObject({ mobile: "9811122233", gender: "FEMALE", whatsappConsent: true, weightKg: 58, heightCm: 160, visitType: "REPEAT" });
    expect(p.nextFollowUpDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  } finally {
    await db.$disconnect();
  }

  // Next step is one tap: the walk-in form opens with her already picked.
  await added.getByRole("link", { name: "Check in now" }).click();
  await expect(page.getByRole("dialog", { name: "Walk-in check-in" }).getByText("Neha Kapoor")).toBeVisible();
});

test("voice fills what it heard and asks for the rest", async ({ browser }) => {
  const page = await signedIn(browser, "reception");
  await page.addInitScript(fakeSpeech("naam Arjun Mehta umar 61 saal"));
  await page.goto("/clinic/patients");
  await page.getByRole("button", { name: "Speak to register" }).click();
  await expect(page.getByLabel("Patient name")).toHaveValue("Arjun Mehta");
  await expect(page.getByLabel("Age in years")).toHaveValue("61");
  await expect(page.getByText("Still need: mobile, gender.")).toBeVisible();
});

test("typing a number already in use shows who has it", async ({ browser }) => {
  const db = e2eDb();
  const existing = await db.patient.findFirstOrThrow({ select: { fullName: true, mobile: true } });
  await db.$disconnect();
  const page = await signedIn(browser, "reception");
  await page.goto("/clinic/patients");
  await page.getByLabel("Mobile").fill(existing.mobile);
  await expect(page.getByText(/This number is already used by/)).toContainText(existing.fullName);
});

test("the app's security headers let its own pages use the microphone", async ({ request }) => {
  // The voice tests fake the mic, so check the real header too: "microphone=()" would block it without any prompt.
  const res = await request.get("/login");
  expect(res.headers()["permissions-policy"]).toContain("microphone=(self)");
});

test("Smart voice: Gemini fills the form, marks its guess, and waits for staff to check", async ({ browser }) => {
  const db = e2eDb();
  await db.clinic.updateMany({ data: { enabledFeatures: "aiVoice" } });
  try {
    const page = await signedIn(browser, "reception");
    await page.addInitScript(fakeSpeech("Sunita ji aayi hain battis ki hongi number 98111 33344 dobara aayi hain save karo"));
    await page.goto("/clinic/patients");
    await page.getByRole("button", { name: "Speak to register" }).click();

    // Filled from Gemini's answer (the fake Gemini in e2e/gemini-mock.ts).
    await expect(page.getByLabel("Patient name")).toHaveValue("Sunita Verma");
    await expect(page.getByLabel("Age in years")).toHaveValue("32");
    await expect(page.getByLabel("Mobile")).toHaveValue("9811133344");
    await expect(page.getByRole("button", { name: "Repeat visit" })).toHaveAttribute("aria-pressed", "true");

    // The guess is shown, and "save karo" did NOT save it.
    const check = page.getByRole("alert").filter({ hasText: "Smart voice guessed" });
    await expect(check).toContainText("Gender");
    await expect(check).toContainText("aayi hain");
    await expect(page.getByRole("status").filter({ hasText: "added" })).toHaveCount(0);

    // Staff confirm the gender: the warning clears, then they save.
    await page.getByRole("button", { name: "Female" }).click();
    await expect(check).toHaveCount(0);
    await page.getByRole("button", { name: "Add patient" }).first().click();
    await expect(page.getByRole("status").filter({ hasText: "Sunita Verma added" })).toBeVisible();
    expect(await db.patient.findFirst({ where: { mobile: "9811133344" }, select: { visitType: true } })).toMatchObject({ visitType: "REPEAT" });
  } finally {
    await db.clinic.updateMany({ data: { enabledFeatures: "" } });
    await db.$disconnect();
  }
});
