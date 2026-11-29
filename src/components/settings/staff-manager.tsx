"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import type { Role } from "@prisma/client";
import { createStaffAction, setStaffActiveAction } from "@/server/actions/clinic";
import { ROLE_LABELS } from "@/lib/auth/permissions";
import { formatDate, formatDateTime } from "@/lib/time";
import { formatPaise, initials } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FormError, FormField } from "@/components/shared/form-field";
import { Pill } from "@/components/shared/status-badge";

type Staff = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: Role;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  doctorProfile: { specialization: string; consultationFee: number; slotDurationMinutes: number } | null;
};

const EMPTY = {
  name: "",
  email: "",
  phone: "",
  role: "RECEPTIONIST" as Role,
  password: "",
  specialization: "",
  consultationFeeRupees: "500",
  slotDurationMinutes: "15",
};

function AddStaffDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const set = (k: keyof typeof EMPTY, v: string) => setValues((s) => ({ ...s, [k]: v }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const isDoctor = values.role === "DOCTOR";
    startTransition(async () => {
      const res = await createStaffAction({
        name: values.name,
        email: values.email,
        phone: values.phone,
        role: values.role,
        password: values.password,
        specialization: isDoctor ? values.specialization : undefined,
        consultationFeeRupees: isDoctor ? values.consultationFeeRupees : undefined,
        slotDurationMinutes: isDoctor ? values.slotDurationMinutes : undefined,
      });
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        setFormError(res.error);
        return;
      }
      toast.success(res.message, { description: `${res.data.name} · ${ROLE_LABELS[res.data.role]}` });
      setValues(EMPTY);
      setErrors({});
      setFormError(null);
      onOpenChange(false);
      router.refresh();
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add staff member</DialogTitle>
          <DialogDescription>They sign in with this email and the temporary password you set.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <FormError message={formError} />
          <FormField label="Full name" htmlFor="s-name" error={errors.name} required>
            <Input id="s-name" value={values.name} onChange={(e) => set("name", e.target.value)} aria-invalid={!!errors.name} />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Email" htmlFor="s-email" error={errors.email} required>
              <Input id="s-email" type="email" value={values.email} onChange={(e) => set("email", e.target.value)} aria-invalid={!!errors.email} />
            </FormField>
            <FormField label="Mobile" htmlFor="s-phone" error={errors.phone}>
              <Input id="s-phone" inputMode="tel" value={values.phone} onChange={(e) => set("phone", e.target.value)} aria-invalid={!!errors.phone} />
            </FormField>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Role" error={errors.role} required>
              <Select value={values.role} onValueChange={(v) => set("role", v)}>
                <SelectTrigger className="w-full">
                  <SelectValue>{ROLE_LABELS[values.role]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="RECEPTIONIST">Receptionist</SelectItem>
                  <SelectItem value="DOCTOR">Doctor</SelectItem>
                  <SelectItem value="CLINIC_ADMIN">Clinic Admin</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="Temporary password" htmlFor="s-password" error={errors.password} hint="8+ characters with a letter and a number" required>
              <Input
                id="s-password"
                type="password"
                autoComplete="new-password"
                value={values.password}
                onChange={(e) => set("password", e.target.value)}
                aria-invalid={!!errors.password}
              />
            </FormField>
          </div>
          {values.role === "DOCTOR" ? (
            <div className="grid gap-4 rounded-md border bg-muted/40 p-3 sm:grid-cols-3">
              <FormField label="Specialization" htmlFor="s-spec" error={errors.specialization} required className="sm:col-span-3">
                <Input id="s-spec" value={values.specialization} onChange={(e) => set("specialization", e.target.value)} aria-invalid={!!errors.specialization} />
              </FormField>
              <FormField label="Fee (₹)" htmlFor="s-fee" error={errors.consultationFeeRupees}>
                <Input id="s-fee" type="number" min={0} value={values.consultationFeeRupees} onChange={(e) => set("consultationFeeRupees", e.target.value)} />
              </FormField>
              <FormField label="Slot length" error={errors.slotDurationMinutes} className="sm:col-span-2">
                <Select value={values.slotDurationMinutes} onValueChange={(v) => set("slotDurationMinutes", v)}>
                  <SelectTrigger className="w-full">
                    <SelectValue>{values.slotDurationMinutes} minutes</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {["10", "15", "20", "30"].map((m) => (
                      <SelectItem key={m} value={m}>
                        {m} minutes
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <p className="text-xs text-muted-foreground sm:col-span-3">
                Default schedule: Mon–Sat, 10:00–13:00 and 17:00–20:00. Doctors can change it in Phase 2.
              </p>
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? <Loader2 className="animate-spin" /> : null}
              Add staff member
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function StaffManager({
  staff,
  canManage,
  currentUserId,
  doctorLimit,
  planName,
}: {
  staff: Staff[];
  canManage: boolean;
  currentUserId: string;
  doctorLimit: number | null;
  planName: string;
}) {
  const activeDoctors = staff.filter((s) => s.role === "DOCTOR" && s.isActive).length;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const toggle = (s: Staff, isActive: boolean) => {
    setBusy(s.id);
    startTransition(async () => {
      const res = await setStaffActiveAction({ userId: s.id, isActive });
      setBusy(null);
      if (!res.ok) toast.error(res.error);
      else {
        toast.success(`${s.name} ${isActive ? "activated" : "deactivated"}`);
        router.refresh();
      }
    });
  };

  return (
    <div>
      <div className="flex flex-col gap-2 border-b px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          {staff.filter((s) => s.isActive).length} active of {staff.length} staff · doctors {activeDoctors}
          {doctorLimit != null ? ` of ${doctorLimit} on ${planName}` : ` (${planName}: unlimited)`}
        </p>
        {canManage ? (
          <Button onClick={() => setOpen(true)}>
            <UserPlus /> Add staff
          </Button>
        ) : null}
      </div>
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="pl-4">Name</TableHead>
            <TableHead>Role</TableHead>
            <TableHead className="hidden lg:table-cell">Doctor details</TableHead>
            <TableHead className="hidden md:table-cell">Last sign-in</TableHead>
            <TableHead className="pr-4 text-right">Active</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {staff.map((s) => (
            <TableRow key={s.id} className={s.isActive ? undefined : "opacity-60"}>
              <TableCell className="pl-4">
                <div className="flex items-center gap-3">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-accent-foreground">
                    {initials(s.name)}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-medium">
                      {s.name}
                      {s.id === currentUserId ? <span className="ml-1.5 text-xs font-normal text-muted-foreground">(you)</span> : null}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">{s.email}</p>
                  </div>
                </div>
              </TableCell>
              <TableCell>
                <Pill tone={s.role === "CLINIC_ADMIN" ? "violet" : s.role === "DOCTOR" ? "blue" : "slate"}>{ROLE_LABELS[s.role]}</Pill>
              </TableCell>
              <TableCell className="hidden text-sm lg:table-cell">
                {s.doctorProfile ? (
                  <>
                    {s.doctorProfile.specialization}
                    <span className="block text-xs text-muted-foreground">
                      {formatPaise(s.doctorProfile.consultationFee)} · {s.doctorProfile.slotDurationMinutes}-min slots
                    </span>
                  </>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </TableCell>
              <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                {s.lastLoginAt ? formatDateTime(s.lastLoginAt) : `Never · added ${formatDate(s.createdAt)}`}
              </TableCell>
              <TableCell className="pr-4 text-right">
                {busy === s.id ? (
                  <Loader2 className="ml-auto size-4 animate-spin text-muted-foreground" />
                ) : (
                  <Switch
                    checked={s.isActive}
                    disabled={!canManage || s.id === currentUserId}
                    onCheckedChange={(v) => toggle(s, v)}
                    aria-label={`${s.isActive ? "Deactivate" : "Activate"} ${s.name}`}
                  />
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {canManage ? <AddStaffDialog open={open} onOpenChange={setOpen} /> : null}
    </div>
  );
}
