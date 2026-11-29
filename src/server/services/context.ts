import type { Prisma, Role } from "@prisma/client";
import { db } from "@/lib/db";
import { can, type Permission } from "@/lib/auth/permissions";
import { forbidden } from "@/lib/errors";

/** The minimum a service needs to know about the caller. Every query is scoped to clinicId. */
export type ActorContext = {
  userId: string;
  clinicId: string;
  role: Role;
  doctorProfileId: string | null;
  /** Automated actions (WhatsApp bot, reminder engine). Logged with no user. */
  system?: boolean;
};

/** The WhatsApp bot and the reminder engine act with front-desk permissions, recorded as "system" in audit logs. */
export function systemActor(clinicId: string): ActorContext {
  return { userId: "", clinicId, role: "RECEPTIONIST", doctorProfileId: null, system: true };
}

/** User id for createdBy/actor columns; null for system actions. */
export const actorUserId = (actor: ActorContext) => (actor.system ? null : actor.userId);

/** Defence in depth: services re-check permissions even though actions already did. */
export function assertCan(actor: ActorContext, permission: Permission): void {
  if (!can(actor.role, permission)) throw forbidden();
}

type Tx = Prisma.TransactionClient | typeof db;

export async function audit(
  tx: Tx,
  actor: ActorContext,
  action: string,
  entityType: string,
  entityId: string | null,
  metadata?: Record<string, unknown>,
) {
  await tx.auditLog.create({
    data: {
      clinicId: actor.clinicId,
      actorId: actorUserId(actor),
      ...(actor.system ? { ipAddress: "system" } : {}),
      action,
      entityType,
      entityId,
      metadata: metadata ? JSON.stringify(metadata) : null,
    },
  });
}
