import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { AppError, conflict } from "@/lib/errors";
import { FEATURES, getPlan, hasFeature, isFeatureOn, parseEnabledFeatures, planFor, type Feature, type PlanId } from "@/lib/plans";

type Client = Prisma.TransactionClient | typeof db;

export async function clinicPlan(clinicId: string, client: Client = db): Promise<PlanId> {
  const c = await client.clinic.findUniqueOrThrow({ where: { id: clinicId }, select: { plan: true } });
  return c.plan;
}

/** True when the plan includes the feature and the clinic has switched it on. */
export async function clinicHas(clinicId: string, feature: Feature, client: Client = db) {
  const c = await client.clinic.findUniqueOrThrow({ where: { id: clinicId }, select: { plan: true, enabledFeatures: true } });
  return isFeatureOn(c.plan, parseEnabledFeatures(c.enabledFeatures), feature);
}

/** Server-side feature check. The UI hides these features too, but this is what enforces it. */
export async function assertFeature(clinicId: string, feature: Feature, client: Client = db) {
  if (await clinicHas(clinicId, feature, client)) return;
  if (!hasFeature(await clinicPlan(clinicId, client), feature)) {
    throw new AppError("FORBIDDEN", `${FEATURES[feature].label} is available from the ${planFor(feature).name} plan.`);
  }
  throw new AppError("FORBIDDEN", `${FEATURES[feature].label} is switched off. A Clinic Admin can turn it on in Settings › Clinic profile.`);
}

/** Enforces the plan's doctor limit before adding or re-activating a doctor. */
export async function assertDoctorSlot(clinicId: string, client: Client = db) {
  const plan = getPlan(await clinicPlan(clinicId, client));
  if (plan.doctorLimit == null) return;
  const active = await client.user.count({ where: { clinicId, role: "DOCTOR", isActive: true } });
  if (active >= plan.doctorLimit) {
    throw conflict(`The ${plan.name} plan includes ${plan.doctorLimit} doctor${plan.doctorLimit === 1 ? "" : "s"}. Upgrade the plan to add more.`);
  }
}
