import type { Metadata } from "next";
import { CalendarCheck2 } from "lucide-react";
import { requirePageAccess } from "@/lib/auth/session";
import { listDoctors } from "@/server/services/appointments";
import { listFollowUps } from "@/server/services/followups";
import { formatDateKey } from "@/lib/time";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { Card } from "@/components/ui/card";
import { FollowUpsTable } from "@/components/followups/follow-ups-table";
import { LockedFeature } from "@/components/plans/locked-feature";
import { hasFeature } from "@/lib/plans";

export const metadata: Metadata = { title: "Follow-ups" };

export default async function FollowUpsPage() {
  const actor = await requirePageAccess("followUp.view");
  if (!hasFeature(actor.clinicPlan, "followUps")) {
    return (
      <>
        <PageHeader title="Follow-ups" description="Follow-up dates set by doctors, ready for reception to book." />
        <LockedFeature feature="followUps" />
      </>
    );
  }
  const [rows, doctors] = await Promise.all([listFollowUps(actor), listDoctors(actor)]);
  const pending = rows.filter((r) => !r.booked).length;

  return (
    <>
      <PageHeader
        title="Follow-ups"
        description={`Follow-up dates set by doctors, from the last 2 weeks to the next 30 days. ${pending} not booked yet. Medical notes are not shown here.`}
      />
      <Card className="gap-0 py-0">
        {rows.length ? (
          <FollowUpsTable
            rows={rows.map((r) => ({ ...r, followUpLabel: formatDateKey(r.followUpDate) }))}
            doctors={doctors.map((d) => ({
              id: d.id,
              name: d.user.name,
              specialization: d.specialization,
              slotDurationMinutes: d.slotDurationMinutes,
              isAvailableOnline: d.isAvailableOnline,
            }))}
          />
        ) : (
          <EmptyState icon={CalendarCheck2} title="No follow-ups due" description="When a doctor sets a follow-up date, it appears here for booking." />
        )}
      </Card>
    </>
  );
}
