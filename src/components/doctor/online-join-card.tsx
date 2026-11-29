"use client";

import { useState } from "react";
import { ExternalLink, Link2, MessageSquare, Phone, Video } from "lucide-react";
import type { OnlineMode } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { MeetingLinkDialog, type MeetingLinkTarget } from "@/components/appointments/meeting-link-dialog";

const MODE = {
  AUDIO: { label: "Audio consultation", icon: Phone },
  VIDEO: { label: "Video consultation", icon: Video },
  CHAT: { label: "Chat consultation", icon: MessageSquare },
} as const;

/**
 * Online consultation MVP: ClinicDesk does not host calls. The doctor joins through a manually supplied link
 * (Google Meet, Zoom, WhatsApp, etc.), then records and completes the consultation here as usual.
 */
export function OnlineJoinCard({
  appointmentId,
  patientName,
  patientMobile,
  mode,
  meetingLink,
  closed,
}: {
  appointmentId: string;
  patientName: string;
  patientMobile: string;
  mode: OnlineMode | null;
  meetingLink: string | null;
  closed: boolean;
}) {
  const [target, setTarget] = useState<MeetingLinkTarget | null>(null);
  const m = MODE[mode ?? "VIDEO"];
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-violet-200 bg-violet-50/60 p-4 sm:flex-row sm:items-center">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-violet-100 text-violet-700">
        <m.icon className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{m.label}</p>
        <p className="truncate text-xs text-muted-foreground">
          {meetingLink ? meetingLink : `No meeting link yet. Add one, or call ${patientName} on ${patientMobile}.`}
        </p>
        <p className="mt-0.5 text-[11px] text-violet-700">Demo: calls happen in your own meeting tool; this app stores the link only.</p>
      </div>
      <div className="flex gap-2">
        {!closed ? (
          <Button variant="outline" size="sm" onClick={() => setTarget({ appointmentId, patientName, current: meetingLink })}>
            <Link2 /> {meetingLink ? "Change link" : "Add link"}
          </Button>
        ) : null}
        {meetingLink ? (
          <Button asChild size="sm">
            <a href={meetingLink} target="_blank" rel="noopener noreferrer">
              <ExternalLink /> Join consultation
            </a>
          </Button>
        ) : (
          <Button size="sm" asChild>
            <a href={`tel:+91${patientMobile}`}>
              <Phone /> Call patient
            </a>
          </Button>
        )}
      </div>
      <MeetingLinkDialog target={target} onOpenChange={(o) => !o && setTarget(null)} as="doctor" />
    </div>
  );
}
