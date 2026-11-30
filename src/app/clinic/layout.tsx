import { AppShell, type MobileTab, type NavItem, type QuickAction } from "@/components/layout/app-shell";
import { requirePageAccess } from "@/lib/auth/session";
import { can, ROLE_LABELS, type Permission } from "@/lib/auth/permissions";
import { inboxUnreadTotal } from "@/server/services/inbox";
import { featureOn, type Feature } from "@/lib/plans";

const NAV: (NavItem & { permission?: Permission; feature?: Feature })[] = [
  { href: "/clinic/dashboard", label: "Dashboard", icon: "dashboard" },
  { href: "/clinic/patients", label: "Patients", icon: "patients" },
  { href: "/clinic/appointments", label: "Appointments", icon: "appointments" },
  { href: "/clinic/queue", label: "Queue", icon: "queue" },
  { href: "/clinic/inbox", label: "WhatsApp inbox", icon: "inbox", permission: "inbox.view" },
  { href: "/clinic/billing", label: "Billing", icon: "billing", permission: "billing.view" },
  { href: "/clinic/follow-ups", label: "Follow-ups", icon: "followups", permission: "followUp.view" },
  { href: "/clinic/reports", label: "Reports", icon: "reports", permission: "reports.view", feature: "reports" },
  { href: "/clinic/notifications", label: "Notifications", icon: "notifications", permission: "notifications.manage", feature: "notificationSettings" },
  { href: "/clinic/settings", label: "Settings", icon: "settings", permission: "settings.view" },
];

// Phone bottom bar: the places the front desk uses all day.
const TABS: (MobileTab & { permission?: Permission })[] = [
  { href: "/clinic/dashboard", label: "Home", icon: "home" },
  { href: "/clinic/patients", label: "Patients", icon: "patients" },
  { href: "/clinic/queue", label: "Queue", icon: "queue" },
  { href: "/clinic/billing", label: "Billing", icon: "billing", permission: "billing.view" },
];

const QUICK: (QuickAction & { permission: Permission })[] = [
  { href: "/clinic/patients?add=1", label: "Add patient", description: "Name, mobile, age: one line", icon: "addPatient", permission: "patient.create" },
  { href: "/clinic/appointments?new=1", label: "Book appointment", description: "Pick doctor, date and time", icon: "book", permission: "appointment.manage" },
  { href: "/clinic/queue?walkin=1", label: "Walk-in check-in", description: "Patient is here without a booking", icon: "walkIn", permission: "queue.manage" },
];

export default async function ClinicLayout({ children }: LayoutProps<"/clinic">) {
  const actor = await requirePageAccess("clinicPanel.access");
  const unread = can(actor.role, "inbox.view") ? await inboxUnreadTotal(actor) : 0;
  const nav: NavItem[] = NAV.filter(
    (n) => (!n.permission || can(actor.role, n.permission)) && (!n.feature || featureOn(actor, n.feature)),
  ).map((n) => ({
    href: n.href,
    label: n.label,
    icon: n.icon,
    ...(n.href === "/clinic/inbox" && unread ? { badge: String(unread) } : {}),
  }));
  return (
    <AppShell
      nav={nav}
      mobileTabs={TABS.filter((t) => !t.permission || can(actor.role, t.permission))}
      quickActions={QUICK.filter((q) => can(actor.role, q.permission))}
      panelLabel="Clinic Panel"
      user={{ name: actor.name, email: actor.email, roleLabel: ROLE_LABELS[actor.role], clinicName: actor.clinicName }}
    >
      {children}
    </AppShell>
  );
}
