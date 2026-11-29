import { db } from "@/lib/db";
import { safeEqual } from "@/lib/auth/google";
import { runScheduledReminders } from "@/server/notifications/service";

/**
 * Scheduled reminders for Cloud Scheduler (or any cron): POST with `Authorization: Bearer <CRON_SECRET>`.
 * Disabled (404) when CRON_SECRET is not set. Safe to call often: every reminder is deduplicated.
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return new Response("Not found", { status: 404 });
  const auth = req.headers.get("authorization") ?? "";
  if (!safeEqual(auth, `Bearer ${secret}`)) return new Response("Unauthorized", { status: 401 });

  const clinics = await db.clinic.findMany({ select: { id: true } });
  const results = [];
  for (const c of clinics) results.push({ clinicId: c.id, ...(await runScheduledReminders(c.id)) });
  return Response.json({ ok: true, ranAt: new Date().toISOString(), results });
}
