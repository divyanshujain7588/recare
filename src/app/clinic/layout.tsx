import { AppShell, type NavItem } from "@/components/layout/app-shell";
import { requirePageAccess } from "@/lib/auth/session";
import { can, ROLE_LABELS, type Permission } from "@/lib/auth/permissions";
import { inboxUnreadTotal } from "@/server/services/inbox";
import { hasFeature, type Feature } from "@/lib/plans";

const NAV: (NavItem & { permission?: Permission; feature?: Feature })[] = [
  { href: "/clinic/dashboard", label: "Dashboard", icon: "dashboard" },
  { href: "/clinic/patients", label: "Patients", icon: "patients" },
  { href: "/clinic/appointments", label: "Appointments", icon: "appointments" },
  { href: "/clinic/queue", label: "Queue", icon: "queue" },
  { href: "/clinic/inbox", label: "WhatsApp inbox", icon: "inbox", permission: "inbox.view" },
  { href: "/clinic/billing", label: "Billing", icon: "billing", permission: "billing.view" },
  { href: "/clinic/follow-ups", label: "Follow-ups", icon: "followups", permission: "followUp.view", feature: "followUps" },
  { href: "/clinic/reports", label: "Reports", icon: "reports", permission: "reports.view", feature: "reports" },
  { href: "/clinic/notifications", label: "Notifications", icon: "notifications", permission: "notifications.manage" },
  { href: "/clinic/settings", label: "Settings", icon: "settings", permission: "settings.view" },
];

export default async function ClinicLayout({ children }: LayoutProps<"/clinic">) {
  const actor = await requirePageAccess("clinicPanel.access");
  const unread = can(actor.role, "inbox.view") ? await inboxUnreadTotal(actor) : 0;
  const nav: NavItem[] = NAV.filter(
    (n) => (!n.permission || can(actor.role, n.permission)) && (!n.feature || hasFeature(actor.clinicPlan, n.feature)),
  ).map((n) => ({
    href: n.href,
    label: n.label,
    icon: n.icon,
    ...(n.href === "/clinic/inbox" && unread ? { badge: String(unread) } : {}),
  }));
  return (
    <AppShell
      nav={nav}
      panelLabel="Clinic Panel"
      user={{ name: actor.name, email: actor.email, roleLabel: ROLE_LABELS[actor.role], clinicName: actor.clinicName }}
    >
      {children}
    </AppShell>
  );
}
