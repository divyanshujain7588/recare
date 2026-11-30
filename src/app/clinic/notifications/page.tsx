import type { Metadata } from "next";
import { Lock, Paperclip } from "lucide-react";
import { requirePageAccess } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/time";
import { getNotificationOverview } from "@/server/services/reports";
import { renderTemplate, TEMPLATES, type TemplateKey } from "@/server/notifications/templates";
import { getProvider } from "@/server/notifications/provider";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { Pill } from "@/components/shared/status-badge";
import { NotificationSettingsForm, ReminderControls } from "@/components/whatsapp/notification-controls";
import { LockedFeature } from "@/components/plans/locked-feature";
import { featureOn } from "@/lib/plans";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata: Metadata = { title: "Notifications" };

const STATUS_TONE = { PENDING: "amber", SENT: "green", FAILED: "red", SKIPPED: "slate" } as const;

export default async function NotificationsPage() {
  const actor = await requirePageAccess("notifications.manage");
  const { clinic, queue, counts } = await getNotificationOverview(actor);
  const templates = (Object.keys(TEMPLATES) as TemplateKey[]).map((key) => {
    const t = TEMPLATES[key];
    return { key, label: t.label, ...renderTemplate(key, { ...t.sample, clinic: clinic.name }) };
  });

  return (
    <>
      <PageHeader
        title="Notifications"
        description={`WhatsApp messages to patients. Provider: ${getProvider().name === "mock" ? "Mock WhatsApp (simulator only, nothing leaves the server)" : getProvider().name}.`}
      />

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        {(["SENT", "PENDING", "SKIPPED", "FAILED"] as const).map((s) => (
          <Card key={s} className="gap-1 px-4 py-3">
            <p className="text-xs text-muted-foreground">{s === "SKIPPED" ? "Skipped (no consent / STOP / disabled)" : s.charAt(0) + s.slice(1).toLowerCase()}</p>
            <p className="text-xl font-semibold tabular-nums">{counts[s] ?? 0}</p>
          </Card>
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>Notification settings</CardTitle>
            <CardDescription>Messages are only sent to patients who opted in. STOP always wins.</CardDescription>
          </CardHeader>
          <CardContent>
            {featureOn(actor, "notificationSettings") ? (
              <NotificationSettingsForm initial={clinic} />
            ) : (
              <LockedFeature feature="notificationSettings" plan={actor.clinicPlan} />
            )}
          </CardContent>
        </Card>

        <Card className="self-start">
          <CardHeader>
            <CardTitle>Run reminders now</CardTitle>
            <CardDescription>
              Demo control. Checks upcoming appointments, due follow-ups and active prescriptions, and sends each reminder once.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ReminderControls />
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>WhatsApp template preview</CardTitle>
          <CardDescription>
            Sample data. <Lock className="inline size-3" /> marks messages with medical content: patients see them, reception does not.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {templates.map((t) => (
            <div key={t.key} className="rounded-lg border bg-[#efeae2] p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold">{t.label}</span>
                <span className="flex items-center gap-1">
                  {t.confidential ? <Lock className="size-3.5 text-violet-700" aria-label="Confidential" /> : null}
                  <span className="font-mono text-[10px] text-slate-600">{t.key}</span>
                </span>
              </div>
              <div className="rounded-lg rounded-tl-none bg-white p-2.5 text-[13px] text-slate-900 shadow-sm">
                {t.attachment ? (
                  <p className="mb-1 flex items-center gap-1 rounded bg-slate-100 px-2 py-1 text-xs">
                    <Paperclip className="size-3" /> {t.attachment === "PRESCRIPTION" ? "Prescription.pdf" : "Bill.pdf"}
                  </p>
                ) : null}
                <p className="whitespace-pre-line">{t.body}</p>
                {t.buttons.length ? (
                  <div className="-mx-2.5 mt-2 border-t">
                    {t.buttons.map((b) => (
                      <p key={b.id} className="border-b px-2 py-1 text-center text-xs font-medium text-sky-700 last:border-b-0">
                        {b.title}
                      </p>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card className="mt-6 gap-0 py-0">
        <CardHeader className="border-b py-4">
          <CardTitle>Recent notifications</CardTitle>
          <CardDescription>Latest 50. Message bodies are not shown here; medical ones stay private to the patient.</CardDescription>
        </CardHeader>
        {queue.length ? (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-4">Created</TableHead>
                <TableHead>Patient</TableHead>
                <TableHead>Message</TableHead>
                <TableHead className="hidden lg:table-cell">Dedupe key</TableHead>
                <TableHead className="pr-4">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {queue.map((n) => (
                <TableRow key={n.id}>
                  <TableCell className="pl-4 whitespace-nowrap text-muted-foreground">{formatDateTime(n.createdAt)}</TableCell>
                  <TableCell>
                    {n.patient?.fullName ?? "—"}
                    <span className="block text-xs text-muted-foreground">{n.patient?.patientCode}</span>
                  </TableCell>
                  <TableCell>
                    {n.title}
                    <span className="block font-mono text-[11px] text-muted-foreground">{n.templateKey ?? n.type}</span>
                  </TableCell>
                  <TableCell className="hidden max-w-56 truncate font-mono text-[11px] text-muted-foreground lg:table-cell">{n.dedupeKey ?? "—"}</TableCell>
                  <TableCell className="pr-4">
                    <Pill tone={STATUS_TONE[n.status]}>{n.status.charAt(0) + n.status.slice(1).toLowerCase()}</Pill>
                    {n.lastError ? <span className="block text-[11px] text-muted-foreground">{n.lastError}</span> : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <EmptyState title="No notifications yet" />
        )}
      </Card>
    </>
  );
}
