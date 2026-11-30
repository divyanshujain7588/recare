import { expect, test } from "@playwright/test";
import { noHorizontalScroll, signedIn, simulatorAs } from "./helpers";

const PHONE = { width: 390, height: 844 };

test.describe("mobile layouts (390 × 844)", () => {
  test("clinic panel pages fit the screen and the menu opens", async ({ browser }) => {
    const page = await signedIn(browser, "admin", PHONE);
    for (const path of ["/clinic/dashboard", "/clinic/patients", "/clinic/appointments", "/clinic/queue", "/clinic/inbox", "/clinic/billing", "/clinic/reports", "/clinic/notifications"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await noHorizontalScroll(page);
    }
    await page.getByRole("button", { name: "Open navigation" }).click();
    await expect(page.getByRole("dialog").getByRole("link", { name: "Billing" })).toBeVisible();
    await page.keyboard.press("Escape");

    // App-style bottom bar: tabs, and "+" opens the quick actions.
    const bar = page.getByRole("navigation", { name: "Quick navigation" });
    await expect(bar.getByRole("link", { name: "Home" })).toBeVisible();
    await bar.getByRole("link", { name: "Patients" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Patient register" })).toBeVisible();
    await bar.getByRole("button", { name: "New" }).click();
    await page.getByRole("dialog").getByRole("link", { name: /Book appointment/ }).click();
    // Forms open as a bottom sheet on phones.
    const sheet = page.getByRole("dialog", { name: "Book appointment" });
    await expect(sheet).toBeVisible();
    const box = (await sheet.boundingBox())!;
    expect(Math.round(box.y + box.height)).toBeGreaterThanOrEqual(PHONE.height - 2);
  });

  test("doctor panel pages fit the screen", async ({ browser }) => {
    const page = await signedIn(browser, "doctor", PHONE);
    for (const path of ["/doctor/dashboard", "/doctor/queue", "/doctor/appointments", "/doctor/messages", "/doctor/availability"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await noHorizontalScroll(page);
    }
    await expect(page.getByRole("navigation", { name: "Quick navigation" }).getByRole("link", { name: "Queue" })).toBeVisible();
  });

  test("WhatsApp simulator works on a phone-sized screen", async ({ browser }) => {
    const sim = await simulatorAs(browser, "Asha Pawar", PHONE);
    await noHorizontalScroll(sim);
    await sim.getByLabel("Message").fill("Hi");
    await sim.getByRole("button", { name: "Send" }).click();
    await expect(sim.getByText(/How can we help you today/).last()).toBeVisible();
  });
});
