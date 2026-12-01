import { createHash, randomBytes } from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Role } from "@prisma/client";
import { db } from "@/lib/db";
import { can, homePathFor, type Permission } from "@/lib/auth/permissions";
import { parseEnabledFeatures, type Feature, type PlanId } from "@/lib/plans";
import { AppError } from "@/lib/errors";

// Must be "__session": Firebase Hosting (recare-clinic.web.app) forwards only this cookie to Cloud Run.
export const SESSION_COOKIE = "__session";

const ttlHours = () => Number(process.env.SESSION_TTL_HOURS) || 12;
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** The authenticated actor, passed into every service call. */
export type Actor = {
  userId: string;
  clinicId: string;
  role: Role;
  name: string;
  email: string;
  clinicName: string;
  clinicPlan: PlanId;
  clinicFeatures: Feature[];
  doctorProfileId: string | null;
};

export async function createSession(userId: string, meta: { userAgent?: string | null; ipAddress?: string | null }) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + ttlHours() * 3600 * 1000);
  await db.session.create({
    data: {
      tokenHash: hashToken(token),
      userId,
      expiresAt,
      userAgent: meta.userAgent?.slice(0, 255) ?? null,
      ipAddress: meta.ipAddress ?? null,
    },
  });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db.session.deleteMany({ where: { tokenHash: hashToken(token) } });
  jar.delete(SESSION_COOKIE);
}

/** Resolves the current user from the session cookie. Memoised per request. */
export const getActor = cache(async (): Promise<Actor | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await db.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: { include: { clinic: { select: { name: true, plan: true, enabledFeatures: true } }, doctorProfile: { select: { id: true } } } } },
  });
  if (!session || session.expiresAt < new Date() || !session.user.isActive) return null;
  const u = session.user;
  return {
    userId: u.id,
    clinicId: u.clinicId,
    role: u.role,
    name: u.name,
    email: u.email,
    clinicName: u.clinic.name,
    clinicPlan: u.clinic.plan,
    clinicFeatures: parseEnabledFeatures(u.clinic.enabledFeatures),
    doctorProfileId: u.doctorProfile?.id ?? null,
  };
});

/** For pages and layouts: redirects to login, or to the user's own panel if not allowed. */
export async function requirePageAccess(permission?: Permission): Promise<Actor> {
  const actor = await getActor();
  if (!actor) redirect("/login");
  if (permission && !can(actor.role, permission)) redirect(homePathFor(actor.role));
  return actor;
}

/** For server actions: throws instead of redirecting. */
export async function requireActor(permission?: Permission): Promise<Actor> {
  const actor = await getActor();
  if (!actor) throw new AppError("UNAUTHENTICATED", "Your session has expired. Please sign in again.");
  if (permission && !can(actor.role, permission)) throw new AppError("FORBIDDEN", "You do not have permission to do this.");
  return actor;
}
