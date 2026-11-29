"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createSession, destroySession, getActor } from "@/lib/auth/session";
import { homePathFor } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { fieldErrors, loginSchema } from "@/lib/validation/schemas";
import { authenticate } from "@/server/services/auth";

export type LoginState = { error?: string; fieldErrors?: Record<string, string>; email?: string };

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = loginSchema.safeParse({ email: formData.get("email"), password: formData.get("password") });
  const email = String(formData.get("email") ?? "");
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error), email };

  const user = await authenticate(parsed.data.email, parsed.data.password);
  if (!user) return { error: "Incorrect email or password, or the account is inactive.", email };

  const h = await headers();
  await createSession(user.id, {
    userAgent: h.get("user-agent"),
    ipAddress: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
  });
  redirect(homePathFor(user.role));
}

export async function logoutAction() {
  const actor = await getActor();
  if (actor) {
    await db.auditLog.create({
      data: { clinicId: actor.clinicId, actorId: actor.userId, action: "auth.logout", entityType: "User", entityId: actor.userId },
    });
  }
  await destroySession();
  redirect("/login");
}
