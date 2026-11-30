import { expect, test } from "@playwright/test";
import { e2eDb, signedIn } from "./helpers";

test.describe("ReCare plans", () => {
  test("pricing page shows the selected plan's features", async ({ page }) => {
    await page.goto("/pricing");
    const plans = page.getByRole("radiogroup", { name: "Plans" });
    await plans.getByRole("radio", { name: /Basic/ }).click();
    await expect(page.getByText("What Basic includes")).toBeVisible();
    await expect(page.getByLabel("Not included").first()).toBeVisible();
    await plans.getByRole("radio", { name: /Pro Max/ }).click();
    await expect(page.getByText("What Pro Max includes")).toBeVisible();
    await expect(page.getByText("Coming soon", { exact: true })).toBeVisible(); // lab tests
    await expect(page.getByText("WhatsApp included")).toHaveCount(3);
  });

  test("Basic locks Pro features; extras stay off until switched on in Settings", async ({ browser }) => {
    const db = e2eDb();
    try {
      const admin = await signedIn(browser, "admin");
      await admin.goto("/clinic/settings?tab=plan");
      await admin.getByRole("radio", { name: /Basic/ }).click();
      await admin.getByRole("button", { name: "Switch to Basic (demo)" }).click();
      await expect(admin.getByText("Switched to Basic")).toBeVisible();

      await admin.goto("/clinic/dashboard");
      const nav = admin.getByRole("navigation", { name: "Main" });
      await expect(nav.getByRole("link", { name: "Follow-ups" })).toBeVisible(); // core in every plan
      await expect(nav.getByRole("link", { name: "Reports" })).toHaveCount(0);
      await admin.goto("/clinic/reports");
      await expect(admin.getByText("Reports and analytics is in the Pro plan")).toBeVisible();
      await admin.goto("/clinic/appointments?new=1");
      await expect(admin.getByRole("dialog").getByRole("radiogroup", { name: "Appointment type" })).toHaveCount(0); // online off: in-person only

      await admin.goto("/clinic/settings?tab=plan");
      await admin.getByRole("radio", { name: /Pro Max/ }).click();
      await admin.getByRole("button", { name: "Switch to Pro Max (demo)" }).click();
      await expect(admin.getByText("Switched to Pro Max")).toBeVisible();
      // Pro Max includes Reports, but extras start switched off: the menu stays simple until the admin turns it on.
      await admin.goto("/clinic/dashboard");
      await expect(admin.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Reports" })).toHaveCount(0);
      await admin.goto("/clinic/reports");
      await expect(admin.getByText("Reports and analytics is switched off")).toBeVisible();
      await admin.goto("/clinic/settings?tab=profile");
      await admin.getByRole("switch", { name: "Reports and analytics" }).click();
      await expect(admin.getByText("Reports and analytics switched on")).toBeVisible();
      await admin.goto("/clinic/dashboard");
      await expect(admin.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Reports" })).toBeVisible();
    } finally {
      await db.clinic.updateMany({ data: { plan: "PRO_MAX", enabledFeatures: "" } });
      await db.$disconnect();
    }
  });
});
