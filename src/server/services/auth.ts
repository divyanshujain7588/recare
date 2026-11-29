import { db } from "@/lib/db";
import { verifyAgainstDummy, verifyPassword } from "@/lib/auth/password";

/** Returns the user when the credentials are valid and the account is active, otherwise null. */
export async function authenticate(email: string, password: string) {
  const user = await db.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!user) return verifyAgainstDummy(password).then(() => null);
  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok || !user.isActive) return null;
  await db.$transaction([
    db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } }),
    db.auditLog.create({
      data: { clinicId: user.clinicId, actorId: user.id, action: "auth.login", entityType: "User", entityId: user.id },
    }),
    // Housekeeping: drop this user's expired sessions.
    db.session.deleteMany({ where: { userId: user.id, expiresAt: { lt: new Date() } } }),
  ]);
  return user;
}

/**
 * Google sign-in: Google has verified the email; the person must already be an active staff member.
 * There is no self sign-up. Returns null when no active account has this email.
 */
export async function findStaffForGoogle(email: string) {
  const user = await db.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!user || !user.isActive) return null;
  await db.$transaction([
    db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } }),
    db.auditLog.create({
      data: { clinicId: user.clinicId, actorId: user.id, action: "auth.login", entityType: "User", entityId: user.id, metadata: JSON.stringify({ method: "google" }) },
    }),
  ]);
  return user;
}
