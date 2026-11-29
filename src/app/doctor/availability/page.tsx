import type { Metadata } from "next";
import { requirePageAccess } from "@/lib/auth/session";
import { getAvailability, getSlotPreview } from "@/server/services/availability";
import { formatDateKey, formatTimeKey } from "@/lib/time";
import { PageHeader } from "@/components/shared/page-header";
import { AvailabilityEditor, LeaveManager } from "@/components/doctor/availability-editor";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata: Metadata = { title: "Availability" };

export default async function AvailabilityPage() {
  const actor = await requirePageAccess("availability.manage");
  const [{ doctor, days }, preview] = await Promise.all([getAvailability(actor), getSlotPreview(actor)]);

  return (
    <>
      <PageHeader title="Availability" description="Your weekly hours, breaks, appointment length and leave. Reception can only book inside these hours." />
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>Weekly schedule</CardTitle>
            <CardDescription>Existing bookings are kept when you change hours; you will see how many fall outside.</CardDescription>
          </CardHeader>
          <CardContent>
            <AvailabilityEditor days={days} slotDurationMinutes={doctor.slotDurationMinutes} isAvailableOnline={doctor.isAvailableOnline} />
          </CardContent>
        </Card>

        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Leave</CardTitle>
              <CardDescription>No slots are offered on leave days</CardDescription>
            </CardHeader>
            <CardContent>
              <LeaveManager leaves={doctor.leaves} />
            </CardContent>
          </Card>

          <Card className="gap-0 py-0">
            <CardHeader className="border-b py-4">
              <CardTitle>Slots, next 7 days</CardTitle>
              <CardDescription>{doctor.slotDurationMinutes}-minute appointments</CardDescription>
            </CardHeader>
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4">Day</TableHead>
                  <TableHead>Hours</TableHead>
                  <TableHead className="pr-4 text-right">Booked / slots</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {preview.map((d) => (
                  <TableRow key={d.date}>
                    <TableCell className="pl-4 whitespace-nowrap">{formatDateKey(d.date)}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {d.onLeave ? (
                        <span className="font-medium text-red-700">On leave</span>
                      ) : d.windows.length ? (
                        d.windows.map((w) => `${formatTimeKey(w.startTime)}–${formatTimeKey(w.endTime)}`).join(", ")
                      ) : (
                        "Not working"
                      )}
                    </TableCell>
                    <TableCell className="pr-4 text-right tabular-nums">
                      {d.totalSlots ? `${d.booked} / ${d.totalSlots}` : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </div>
      </div>
    </>
  );
}
