"use client";

import { useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BellRing, Loader2, Play, Stethoscope } from "lucide-react";
import { toast } from "sonner";
import type { AppointmentStatus, AppointmentType } from "@prisma/client";
import { doctorCallNextAction, startConsultationAction } from "@/server/actions/doctor";
import { Button } from "@/components/ui/button";

/** Calls the next waiting token into consultation and opens the consultation screen. */
export function CallNextButton({ disabled, size = "default" }: { disabled?: boolean; size?: "default" | "lg" | "sm" }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      size={size}
      disabled={disabled || pending}
      onClick={() =>
        startTransition(async () => {
          const res = await doctorCallNextAction();
          if (!res.ok) {
            toast.error(res.error);
            return;
          }
          toast.success(`Token ${res.data.tokenNumber} called`, { description: res.data.patientName });
          router.push(`/doctor/consultations/${res.data.appointmentId}`);
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" /> : <BellRing />}
      Call next patient
    </Button>
  );
}

/** Per-appointment action for the doctor: open an active or finished consultation, or start a waiting/online one. */
export function ConsultationLink({
  appointment,
  isToday,
  busy = false,
}: {
  appointment: { id: string; status: AppointmentStatus; type: AppointmentType };
  isToday: boolean;
  /** The doctor is already in another consultation: hide "Start" (the server would refuse it anyway). */
  busy?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const a = appointment;

  if (a.status === "IN_CONSULTATION" || a.status === "COMPLETED") {
    return (
      <Button asChild size="sm" variant={a.status === "IN_CONSULTATION" ? "default" : "outline"}>
        <Link href={`/doctor/consultations/${a.id}`}>
          <Stethoscope /> {a.status === "IN_CONSULTATION" ? "Open" : "View"}
        </Link>
      </Button>
    );
  }
  const canStart = isToday && (a.status === "WAITING" || a.status === "CHECKED_IN" || (a.status === "BOOKED" && a.type === "ONLINE"));
  if (!canStart || busy) return null;
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const res = await startConsultationAction({ appointmentId: a.id });
          if (!res.ok) {
            toast.error(res.error);
            return;
          }
          router.push(`/doctor/consultations/${a.id}`);
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" /> : <Play />}
      Start
    </Button>
  );
}
