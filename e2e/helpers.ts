import { expect, type Browser, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

export const PASSWORD = "Clinic@123";
export const USERS = {
  admin: "admin@sanjeevani.test",
  reception: "reception@sanjeevani.test",
  doctor: "dr.arjun@sanjeevani.test",
} as const;

/** Read-only access to the e2e database, for looking up ids the UI does not show. */
export const e2eDb = () => new PrismaClient({ datasourceUrl: "file:./e2e.db" });

/** Each role gets its own browser context, like separate browser windows in a demo. */
export async function signedIn(browser: Browser, who: keyof typeof USERS, viewport?: { width: number; height: number }) {
  const context = await browser.newContext(viewport ? { viewport } : {});
  const page = await context.newPage();
  await page.goto("/login");
  await page.locator("#email").fill(USERS[who]);
  await page.locator("#password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(who === "doctor" ? /\/doctor\/dashboard/ : /\/clinic\/dashboard/);
  // Wait for the dashboard to finish rendering before navigating elsewhere.
  await expect(page.getByRole("heading", { level: 1, name: /Good day/ })).toBeVisible();
  return page;
}

/** Opens the WhatsApp simulator as a demo patient. */
export async function simulatorAs(browser: Browser, patientName: string, viewport?: { width: number; height: number }) {
  const context = await browser.newContext(viewport ? { viewport } : {});
  const page = await context.newPage();
  await page.goto("/demo/whatsapp");
  await page.getByRole("list", { name: "Demo patients" }).getByRole("button", { name: new RegExp(patientName) }).click();
  await expect(page.getByText(`Chatting as ${patientName}`)).toBeVisible();
  return page;
}

/** Taps a reply button on the newest bot message. */
export async function tap(sim: Page, title: string | RegExp) {
  const button = sim.getByLabel("Patient phone").getByRole("button", { name: title }).and(sim.locator(":enabled")).last();
  await button.click();
}

export async function noHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
}
