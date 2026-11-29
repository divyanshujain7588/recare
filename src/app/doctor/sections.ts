import type { NavItem } from "@/components/layout/app-shell";

/** Doctor Panel sections that are scaffolded now and built out in Phase 2. */
export const DOCTOR_SECTIONS: {
  slug: string;
  label: string;
  icon: NavItem["icon"];
  description: string;
  features: string[];
}[] = [
  {
    slug: "queue",
    label: "Live queue",
    icon: "queue",
    description: "See who is waiting and call the next patient from your desk.",
    features: ["Call next patient", "Start and complete consultations", "Wait-time view"],
  },
  {
    slug: "appointments",
    label: "Appointments",
    icon: "appointments",
    description: "Your own schedule across in-person and online visits.",
    features: ["Day and week schedule", "Reschedule or cancel own appointments", "Join online consultations"],
  },
  {
    slug: "patients",
    label: "Patients & records",
    icon: "records",
    description: "Medical history, diagnosis and notes, visible only to doctors.",
    features: ["Medical history timeline", "Write diagnosis and clinical notes", "Vitals and uploaded reports"],
  },
  {
    slug: "prescriptions",
    label: "Prescriptions",
    icon: "prescriptions",
    description: "Digital prescriptions, sent to the patient on WhatsApp automatically.",
    features: ["Medicine templates", "Versioned prescriptions (never edited in place)", "Medicine reminders"],
  },
  {
    slug: "availability",
    label: "Availability",
    icon: "availability",
    description: "Set your weekly timings, breaks and leave.",
    features: ["Weekly timings and breaks", "Leave days", "Slot length and online availability"],
  },
];
