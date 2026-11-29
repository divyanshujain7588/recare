import type { AppointmentStatus, QueueStatus } from "@prisma/client";
import { minutesToTime, timeToMinutes } from "@/lib/time";

export type TimeWindow = { startTime: string; endTime: string };

/** All slot start times ("HH:mm") that fully fit inside the availability windows. */
export function generateSlotTimes(windows: TimeWindow[], slotMinutes: number): string[] {
  if (slotMinutes <= 0) return [];
  const times = new Set<string>();
  for (const w of windows) {
    const end = timeToMinutes(w.endTime);
    for (let t = timeToMinutes(w.startTime); t + slotMinutes <= end; t += slotMinutes) {
      times.add(minutesToTime(t));
    }
  }
  return [...times].sort();
}

/** Half-open interval overlap: [aStart, aEnd) vs [bStart, bEnd). */
export function overlaps(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/** Statuses that occupy a doctor's slot. */
export const ACTIVE_APPOINTMENT_STATUSES: AppointmentStatus[] = [
  "SCHEDULED",
  "CHECKED_IN",
  "IN_CONSULTATION",
  "COMPLETED",
];

export const slotKeyFor = (doctorId: string, startsAt: Date) => `${doctorId}|${startsAt.toISOString()}`;

export type QueueAction = "start" | "complete" | "skip" | "requeue" | "remove";

const QUEUE_TRANSITIONS: Record<QueueAction, { from: QueueStatus[]; to: QueueStatus }> = {
  start: { from: ["WAITING", "SKIPPED"], to: "IN_CONSULTATION" },
  complete: { from: ["IN_CONSULTATION"], to: "COMPLETED" },
  skip: { from: ["WAITING"], to: "SKIPPED" },
  requeue: { from: ["SKIPPED"], to: "WAITING" },
  remove: { from: ["WAITING", "SKIPPED"], to: "CANCELLED" },
};

/** Returns the next queue status, or null when the action is not allowed from the current status. */
export function nextQueueStatus(current: QueueStatus, action: QueueAction): QueueStatus | null {
  const rule = QUEUE_TRANSITIONS[action];
  return rule.from.includes(current) ? rule.to : null;
}

/** Appointment status that mirrors a queue status. */
export function appointmentStatusForQueue(status: QueueStatus): AppointmentStatus {
  switch (status) {
    case "IN_CONSULTATION":
      return "IN_CONSULTATION";
    case "COMPLETED":
      return "COMPLETED";
    case "CANCELLED":
      return "SCHEDULED";
    default:
      return "CHECKED_IN";
  }
}
