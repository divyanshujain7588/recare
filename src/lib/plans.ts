/**
 * ReCare plans. Single source of truth for the pricing page, the in-app Plan tab, the static landing page
 * (scripts/build-site.ts) and server-side feature checks (src/server/services/plan.ts).
 * Prices are not decided yet: `price` stays null until they are.
 */

export type PlanId = "BASIC" | "PRO" | "PRO_MAX";

export type Feature =
  | "followUps"
  | "onlineConsult"
  | "doctorEscalation"
  | "reports"
  | "feedback"
  | "auditLog"
  | "notificationSettings"
  | "labTests";

/** In every plan, including Basic (the MVP). WhatsApp is part of all three. */
export const CORE_FEATURES = [
  "Patient registration and search",
  "Appointments with calendar, reschedule and cancel",
  "Queue with tokens and check-in",
  "Doctor consultation with vitals, diagnosis and notes",
  "Digital prescriptions with PDF",
  "Billing, invoices and cash / UPI / card payments",
  "WhatsApp bot: patients book, reschedule and cancel",
  "WhatsApp: thank-you, prescription and bill sent to the patient",
  "WhatsApp appointment and medicine reminders",
  "WhatsApp chat inbox for the clinic team",
] as const;

export const FEATURES: Record<Feature, { label: string; description: string; comingSoon?: boolean }> = {
  followUps: { label: "Follow-up management", description: "Follow-up list for reception, WhatsApp follow-up reminders with one-tap booking" },
  onlineConsult: { label: "Online consultations", description: "Audio, video or chat visits with meeting links" },
  doctorEscalation: { label: "Doctor answers on WhatsApp", description: "Patients' medical questions routed privately to their doctor" },
  reports: { label: "Reports and analytics", description: "Revenue, payments, appointments and no-show rate" },
  feedback: { label: "Patient feedback", description: "Rate-your-visit on WhatsApp and feedback reports" },
  auditLog: { label: "Audit log", description: "Who viewed or changed records, bills and settings" },
  notificationSettings: { label: "Notification controls", description: "Choose which WhatsApp messages go out, reminder timing, emergency text" },
  labTests: { label: "Lab tests", description: "Lab orders, report upload and delivery on WhatsApp", comingSoon: true },
};

export type Plan = {
  id: PlanId;
  name: string;
  tagline: string;
  /** Monthly price in rupees; null = to be announced. */
  price: number | null;
  doctorLimit: number | null; // null = unlimited
  features: Feature[];
  recommended?: boolean;
};

export const PLANS: Plan[] = [
  {
    id: "BASIC",
    name: "Basic",
    tagline: "Everything a single-doctor clinic needs, with WhatsApp built in.",
    price: null,
    doctorLimit: 1,
    features: [],
  },
  {
    id: "PRO",
    name: "Pro",
    tagline: "For growing clinics: follow-ups, online visits and reports.",
    price: null,
    doctorLimit: 5,
    features: ["followUps", "onlineConsult", "doctorEscalation", "reports", "feedback"],
    recommended: true,
  },
  {
    id: "PRO_MAX",
    name: "Pro Max",
    tagline: "Multi-doctor clinics that want full control and lab tests.",
    price: null,
    doctorLimit: null,
    features: ["followUps", "onlineConsult", "doctorEscalation", "reports", "feedback", "auditLog", "notificationSettings", "labTests"],
  },
];

export const PRICE_TBD = "Pricing coming soon";

export function getPlan(id: PlanId): Plan {
  return PLANS.find((p) => p.id === id) ?? PLANS[0]!;
}

export function hasFeature(plan: PlanId, feature: Feature): boolean {
  return getPlan(plan).features.includes(feature) && !FEATURES[feature].comingSoon;
}

/** Lowest plan that includes a feature, for "Available in Pro" hints. */
export function planFor(feature: Feature): Plan {
  return PLANS.find((p) => p.features.includes(feature)) ?? PLANS[PLANS.length - 1]!;
}
