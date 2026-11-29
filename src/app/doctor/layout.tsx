import { AppShell, type NavItem } from "@/components/layout/app-shell";
import { requirePageAccess } from "@/lib/auth/session";
import { ROLE_LABELS } from "@/lib/auth/permissions";
import { DOCTOR_SECTIONS } from "./sections";

const NAV: NavItem[] = [
  { href: "/doctor/dashboard", label: "Dashboard", icon: "dashboard" },
  ...DOCTOR_SECTIONS.map((s) => ({ href: `/doctor/${s.slug}`, label: s.label, icon: s.icon, badge: "Phase 2" })),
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
