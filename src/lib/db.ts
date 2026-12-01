import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;

/** Production runs on PostgreSQL (Cloud SQL); local demos and tests on SQLite. */
export const isPostgres = (process.env.DATABASE_URL ?? "").startsWith("postgres");

/**
 * "Contains, ignoring upper/lower case" for names and other free text. Postgres needs mode: "insensitive";
 * SQLite already ignores case and its client rejects the option, so it is only added on Postgres.
 */
export function textContains(q: string): { contains: string } {
  return (isPostgres ? { contains: q, mode: "insensitive" } : { contains: q }) as { contains: string };
}
