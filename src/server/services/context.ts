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
};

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
      actorId: actor.userId,
      action,
      entityType,
      entityId,
      metadata: metadata ? JSON.stringify(metadata) : null,
    },
  });
}
