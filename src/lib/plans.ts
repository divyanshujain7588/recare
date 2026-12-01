/**
 * ReCare plans. Single source of truth for the pricing page, the in-app Plan tab, the static landing page
 * (scripts/build-site.ts) and server-side feature checks (src/server/services/plan.ts).
 * Prices are not decided yet: `price` stays null until they are.
 */

export type PlanId = "BASIC" | "PRO" | "PRO_MAX";

export type Feature =
  | "aiVoice"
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
  "Bill made automatically when the doctor completes the visit",
  "Follow-up list, with a WhatsApp reminder 2 days before the follow-up date",
  "WhatsApp: thank-you, prescription and bill sent to the patient",
  "WhatsApp appointment and medicine reminders",
  "WhatsApp chat inbox for the clinic team",
] as const;

export const FEATURES: Record<Feature, { label: string; description: string; comingSoon?: boolean }> = {
  aiVoice: {
    label: "Smart voice registration (Gemini AI)",
    description: "Gemini listens to the recording and fills the register from any Hindi / Hinglish / English, and marks what it guessed. The recording and details are sent to Google AI",
  },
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
    features: ["aiVoice"],
  },
  {
    id: "PRO",
    name: "Pro",
    tagline: "For growing clinics: online visits, doctor answers and reports.",
    price: null,
    doctorLimit: 5,
    features: ["aiVoice", "onlineConsult", "doctorEscalation", "reports", "feedback"],
    recommended: true,
  },
  {
    id: "PRO_MAX",
    name: "Pro Max",
    tagline: "Multi-doctor clinics that want full control and lab tests.",
    price: null,
    doctorLimit: null,
    features: ["aiVoice", "onlineConsult", "doctorEscalation", "reports", "feedback", "auditLog", "notificationSettings", "labTests"],
  },
];

export const PRICE_TBD = "Pricing coming soon";

export function getPlan(id: PlanId): Plan {
  return PLANS.find((p) => p.id === id) ?? PLANS[0]!;
}

export function hasFeature(plan: PlanId, feature: Feature): boolean {
  return getPlan(plan).features.includes(feature) && !FEATURES[feature].comingSoon;
}

/**
 * Extra features stay off until the clinic switches them on (Settings › Clinic profile), so small clinics
 * get a simple app. A feature works only when the plan includes it AND the clinic has turned it on.
 */
export const FEATURE_KEYS = Object.keys(FEATURES) as Feature[];

export function parseEnabledFeatures(value: string | null | undefined): Feature[] {
  const keys = new Set(FEATURE_KEYS);
  return (value ?? "").split(",").map((v) => v.trim()).filter((v): v is Feature => keys.has(v as Feature));
}

export function isFeatureOn(plan: PlanId, enabled: readonly Feature[], feature: Feature): boolean {
  return hasFeature(plan, feature) && enabled.includes(feature);
}

/** For pages: the signed-in user's clinic. */
export function featureOn(actor: { clinicPlan: PlanId; clinicFeatures: readonly Feature[] }, feature: Feature): boolean {
  return isFeatureOn(actor.clinicPlan, actor.clinicFeatures, feature);
}

/** Lowest plan that includes a feature, for "Available in Pro" hints. */
export function planFor(feature: Feature): Plan {
  return PLANS.find((p) => p.features.includes(feature)) ?? PLANS[PLANS.length - 1]!;
}
