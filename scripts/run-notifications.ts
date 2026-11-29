/**
 * Runs the reminder check once for every clinic: appointment reminders, due follow-ups and medicine reminders.
 * Safe to run repeatedly (each reminder has a dedupe key). Use it from cron or a scheduler in production.
 *
 *   npm run notifications:run              # uses each clinic's reminder lead time
 *   npm run notifications:run -- --days 7  # demo: treat the next 7 days as due
 */
import { db } from "../src/lib/db";
import { runScheduledReminders } from "../src/server/notifications/service";

async function main() {
  const i = process.argv.indexOf("--days");
  const days = i > -1 ? Number(process.argv[i + 1]) : 0;
  const lookaheadHours = Number.isFinite(days) && days > 0 ? Math.round(days * 24) : 0;
  const clinics = await db.clinic.findMany({ select: { id: true, name: true } });
  for (const c of clinics) {
    const r = await runScheduledReminders(c.id, { lookaheadHours });
    console.log(
      `${c.name}: ${r.delivered} sent, ${r.skipped} skipped (new: ${r.appointmentReminders} appointment, ${r.followUps} follow-up, ${r.medicineReminders} medicine)`,
    );
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
