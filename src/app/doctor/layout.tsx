import { AppShell, type MobileTab, type NavItem } from "@/components/layout/app-shell";
import { requirePageAccess } from "@/lib/auth/session";
import { ROLE_LABELS } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { featureOn } from "@/lib/plans";

const NAV: NavItem[] = [
  { href: "/doctor/dashboard", label: "Dashboard", icon: "dashboard" },
  { href: "/doctor/queue", label: "Live queue", icon: "queue" },
  { href: "/doctor/appointments", label: "Appointments", icon: "appointments" },
  { href: "/doctor/patients", label: "Patients & records", icon: "records" },
  { href: "/doctor/prescriptions", label: "Prescriptions", icon: "prescriptions" },
  { href: "/doctor/messages", label: "Patient questions", icon: "inbox" },
  { href: "/doctor/availability", label: "Availability", icon: "availability" },
];

// Phone bottom bar for doctors.
const TABS: MobileTab[] = [
  { href: "/doctor/dashboard", label: "Home", icon: "home" },
  { href: "/doctor/queue", label: "Queue", icon: "queue" },
  { href: "/doctor/patients", label: "Patients", icon: "records" },
  { href: "/doctor/prescriptions", label: "Rx", icon: "prescriptions" },
];

export default async function DoctorLayout({ children }: LayoutProps<"/doctor">) {
  const actor = await requirePageAccess("doctorPanel.access");
  const open = await db.whatsAppConversation.count({
    where: { clinicId: actor.clinicId, escalatedToId: actor.doctorProfileId ?? "__none__", status: "ESCALATED" },
  });
  const nav = NAV.filter((n) => n.href !== "/doctor/messages" || featureOn(actor, "doctorEscalation")).map((n) =>
    n.href === "/doctor/messages" && open ? { ...n, badge: String(open) } : n,
  );
  return (
    <AppShell
      nav={nav}
      mobileTabs={TABS}
      panelLabel="Doctor Panel"
      user={{ name: actor.name, email: actor.email, roleLabel: ROLE_LABELS[actor.role], clinicName: actor.clinicName }}
    >
      {children}
    </AppShell>
  );
}
