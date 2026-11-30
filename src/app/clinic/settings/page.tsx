import type { Metadata } from "next";
import { Check, Minus } from "lucide-react";
import type { Role } from "@prisma/client";
import { requirePageAccess } from "@/lib/auth/session";
import { can, PERMISSION_LABELS, ROLE_LABELS } from "@/lib/auth/permissions";
import { getPlan } from "@/lib/plans";
import { getClinicProfile, listStaff } from "@/server/services/settings";
import { PageHeader } from "@/components/shared/page-header";
import { ClinicProfileForm } from "@/components/settings/clinic-profile-form";
import { StaffManager } from "@/components/settings/staff-manager";
import { PlanSettings } from "@/components/plans/plan-settings";
import { FeatureSwitches } from "@/components/settings/feature-switches";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata: Metadata = { title: "Settings" };

const ROLES: Role[] = ["CLINIC_ADMIN", "RECEPTIONIST", "DOCTOR"];

export default async function SettingsPage({ searchParams }: PageProps<"/clinic/settings">) {
  const actor = await requirePageAccess("settings.view");
  const sp = await searchParams;
  const tab = typeof sp.tab === "string" && ["profile", "staff", "roles", "plan"].includes(sp.tab) ? sp.tab : "profile";
  const [clinic, staff] = await Promise.all([getClinicProfile(actor), listStaff(actor)]);
  const isAdmin = can(actor.role, "settings.manage");

  return (
    <>
      <PageHeader
        title="Settings"
        description={isAdmin ? "Manage your clinic profile, staff and access." : "View clinic details and staff. Changes need a Clinic Admin."}
      />
      <Tabs defaultValue={tab} className="gap-4">
        <TabsList>
          <TabsTrigger value="profile">Clinic profile</TabsTrigger>
          <TabsTrigger value="staff">Staff</TabsTrigger>
          <TabsTrigger value="roles">Roles &amp; permissions</TabsTrigger>
          <TabsTrigger value="plan">Plan</TabsTrigger>
        </TabsList>

        <TabsContent value="plan">
          <PlanSettings current={actor.clinicPlan} canSwitch={isAdmin} demoMode={process.env.DEMO_MODE === "true"} />
        </TabsContent>

        <TabsContent value="profile">
          <Card className="max-w-3xl">
            <CardHeader>
              <CardTitle>Clinic profile</CardTitle>
              <CardDescription>Shown on bills, prescriptions and WhatsApp messages.</CardDescription>
            </CardHeader>
            <CardContent>
              <ClinicProfileForm clinic={clinic} canEdit={isAdmin} />
            </CardContent>
          </Card>
          <Card className="mt-4 max-w-3xl">
            <CardHeader>
              <CardTitle>Extra features</CardTitle>
              <CardDescription>
                ReCare starts simple: patients, appointments, billing, follow-ups and WhatsApp. Switch on extras only if your clinic needs them.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <FeatureSwitches plan={actor.clinicPlan} enabled={actor.clinicFeatures} canEdit={isAdmin} />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="staff">
          <Card className="gap-0 py-0">
            <StaffManager
              staff={staff}
              canManage={can(actor.role, "staff.manage")}
              currentUserId={actor.userId}
              doctorLimit={getPlan(actor.clinicPlan).doctorLimit}
              planName={getPlan(actor.clinicPlan).name}
            />
          </Card>
        </TabsContent>

        <TabsContent value="roles">
          <Card className="gap-0 py-0">
            <CardHeader className="border-b py-4">
              <CardTitle>Roles &amp; permissions</CardTitle>
              <CardDescription>
                Enforced on the server for every page and action. Medical records are visible to doctors only.
              </CardDescription>
            </CardHeader>
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4">Permission</TableHead>
                  {ROLES.map((r) => (
                    <TableHead key={r} className="text-center last:pr-4">
                      {ROLE_LABELS[r]}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {PERMISSION_LABELS.map((p) => (
                  <TableRow key={p.permission}>
                    <TableCell className="pl-4">{p.label}</TableCell>
                    {ROLES.map((r) => (
                      <TableCell key={r} className="text-center last:pr-4">
                        {can(r, p.permission) ? (
                          <Check className="mx-auto size-4 text-green-600" aria-label="Allowed" />
                        ) : (
                          <Minus className="mx-auto size-4 text-muted-foreground/50" aria-label="Not allowed" />
                        )}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>
      </Tabs>
    </>
  );
}
