import { AppShell, type NavItem } from "@/components/layout/app-shell";
import { requirePageAccess } from "@/lib/auth/session";
import { ROLE_LABELS } from "@/lib/auth/permissions";

const NAV: NavItem[] = [
  { href: "/doctor/dashboard", label: "Dashboard", icon: "dashboard" },
  { href: "/doctor/queue", label: "Live queue", icon: "queue" },
  { href: "/doctor/appointments", label: "Appointments", icon: "appointments" },
  { href: "/doctor/patients", label: "Patients & records", icon: "records" },
  { href: "/doctor/prescriptions", label: "Prescriptions", icon: "prescriptions" },
  { href: "/doctor/availability", label: "Availability", icon: "availability" },
];

export default async function DoctorLayout({ children }: LayoutProps<"/doctor">) {
  const actor = await requirePageAccess("doctorPanel.access");
  return (
    <AppShell
      nav={NAV}
      panelLabel="Doctor Panel"
      user={{ name: actor.name, email: actor.email, roleLabel: ROLE_LABELS[actor.role], clinicName: actor.clinicName }}
    >
      {children}
    </AppShell>
  );
}
