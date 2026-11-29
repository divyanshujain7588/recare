/**
 * Date/time helpers for the clinic timezone.
 * India Standard Time has a fixed +05:30 offset and no daylight saving,
 * so local wall-clock times can be converted to UTC without a tz database.
 */
export const CLINIC_TIMEZONE = "Asia/Kolkata";
const OFFSET = "+05:30";

/** "YYYY-MM-DD" for the given instant, in clinic local time. */
export function toDateKey(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: CLINIC_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** "HH:mm" (24h) for the given instant, in clinic local time. */
export function toTimeKey(date: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: CLINIC_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

/** UTC instant for a clinic-local date and "HH:mm" time. */
export function clinicDateTime(dateKey: string, time: string): Date {
  return new Date(`${dateKey}T${time}:00${OFFSET}`);
}

/** [start, end) UTC range covering one clinic-local day. */
export function dayRange(dateKey: string): { start: Date; end: Date } {
  return { start: clinicDateTime(dateKey, "00:00"), end: clinicDateTime(addDays(dateKey, 1), "00:00") };
}

export function addDays(dateKey: string, days: number): string {
  const d = new Date(`${dateKey}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 0 = Sunday ... 6 = Saturday. */
export function dayOfWeek(dateKey: string): number {
  return new Date(`${dateKey}T00:00:00Z`).getUTCDay();
}

/** Monday of the week containing dateKey. */
export function startOfWeek(dateKey: string): string {
  const dow = dayOfWeek(dateKey);
  return addDays(dateKey, dow === 0 ? -6 : 1 - dow);
}

export function isValidDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function timeToMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

export function minutesToTime(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

const timeFmt = new Intl.DateTimeFormat("en-IN", {
  timeZone: CLINIC_TIMEZONE,
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});
const dateFmt = new Intl.DateTimeFormat("en-IN", {
  timeZone: CLINIC_TIMEZONE,
  day: "numeric",
  month: "short",
  year: "numeric",
});
const shortDateFmt = new Intl.DateTimeFormat("en-IN", {
  timeZone: CLINIC_TIMEZONE,
  weekday: "short",
  day: "numeric",
  month: "short",
});

export function formatTime(date: Date): string {
  return timeFmt.format(date).toUpperCase();
}

export function formatDate(date: Date): string {
  return dateFmt.format(date);
}

export function formatDateTime(date: Date): string {
  return `${formatDate(date)}, ${formatTime(date)}`;
}

/** e.g. "Mon, 30 Nov" for a date key. */
export function formatDateKey(dateKey: string): string {
  return shortDateFmt.format(clinicDateTime(dateKey, "12:00"));
}

export function formatTimeKey(time: string): string {
  return formatTime(clinicDateTime("2026-01-01", time));
}

/** Age in whole years from DOB, or from a recorded age plus elapsed time. */
export function computeAge(
  input: { dateOfBirth: Date | null; ageYears: number | null; ageRecordedAt: Date | null },
  now: Date = new Date(),
): number | null {
  if (input.dateOfBirth) {
    const dob = input.dateOfBirth;
    let age = now.getUTCFullYear() - dob.getUTCFullYear();
    const m = now.getUTCMonth() - dob.getUTCMonth();
    if (m < 0 || (m === 0 && now.getUTCDate() < dob.getUTCDate())) age--;
    return Math.max(age, 0);
  }
  if (input.ageYears != null) {
    const recorded = input.ageRecordedAt ?? now;
    const elapsed = Math.floor((now.getTime() - recorded.getTime()) / (365.25 * 24 * 3600 * 1000));
    return input.ageYears + Math.max(elapsed, 0);
  }
  return null;
}
