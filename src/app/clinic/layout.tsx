import { AppShell, type NavItem } from "@/components/layout/app-shell";
import { requirePageAccess } from "@/lib/auth/session";
import { ROLE_LABELS } from "@/lib/auth/permissions";

const NAV: NavItem[] = [
  { href: "/clinic/dashboard", label: "Dashboard", icon: "dashboard" },
  { href: "/clinic/patients", label: "Patients", icon: "patients" },
  { href: "/clinic/appointments", label: "Appointments", icon: "appointments" },
  { href: "/clinic/queue", label: "Queue", icon: "queue" },
  { href: "/clinic/billing", label: "Billing", icon: "billing" },
  { href: "/clinic/follow-ups", label: "Follow-ups", icon: "followups" },
  { href: "/clinic/settings", label: "Settings", icon: "settings" },
];

export default async function ClinicLayout({ children }: LayoutProps<"/clinic">) {
  const actor = await requirePageAccess("clinicPanel.access");
  return (
    <AppShell
      nav={NAV}
      panelLabel="Clinic Panel"
      user={{ name: actor.name, email: actor.email, roleLabel: ROLE_LABELS[actor.role], clinicName: actor.clinicName }}
    >
      {children}
    </AppShell>
  );
}
