"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Lock } from "lucide-react";
import { toast } from "sonner";
import { updateClinicProfileAction } from "@/server/actions/clinic";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormError, FormField } from "@/components/shared/form-field";

type Clinic = {
  name: string;
  code: string;
  phone: string;
  email: string | null;
  addressLine: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  gstin: string | null;
  timezone: string;
  openingTime: string;
  closingTime: string;
};

export function ClinicProfileForm({ clinic, canEdit }: { clinic: Clinic; canEdit: boolean }) {
  const router = useRouter();
  const [values, setValues] = useState({
    name: clinic.name,
    phone: clinic.phone,
    email: clinic.email ?? "",
    addressLine: clinic.addressLine ?? "",
    city: clinic.city ?? "",
    state: clinic.state ?? "",
    pincode: clinic.pincode ?? "",
    gstin: clinic.gstin ?? "",
    openingTime: clinic.openingTime,
    closingTime: clinic.closingTime,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const field = (key: keyof typeof values, label: string, opts: { type?: string; required?: boolean; className?: string; inputMode?: "tel" | "numeric" } = {}) => (
    <FormField label={label} htmlFor={key} error={errors[key]} required={opts.required} className={opts.className}>
      <Input
        id={key}
        type={opts.type ?? "text"}
        inputMode={opts.inputMode}
        value={values[key]}
        disabled={!canEdit}
        aria-invalid={!!errors[key]}
        onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
      />
    </FormField>
  );

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await updateClinicProfileAction(values);
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        setFormError(res.error);
        return;
      }
      setErrors({});
      setFormError(null);
      toast.success(res.message);
      router.refresh();
    });
  };

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      {!canEdit ? (
        <div className="flex items-center gap-2 rounded-md border bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
          <Lock className="size-4" /> Only the Clinic Admin can change clinic settings.
        </div>
      ) : null}
      <FormError message={formError} />
      <div className="grid gap-4 sm:grid-cols-2">
        {field("name", "Clinic name", { required: true, className: "sm:col-span-2" })}
        {field("phone", "Phone", { required: true, inputMode: "tel" })}
        {field("email", "Email", { type: "email" })}
        {field("addressLine", "Address", { className: "sm:col-span-2" })}
        {field("city", "City")}
        {field("state", "State")}
        {field("pincode", "PIN code", { inputMode: "numeric" })}
        {field("gstin", "GSTIN")}
        {field("openingTime", "Opens at", { type: "time", required: true })}
        {field("closingTime", "Closes at", { type: "time", required: true })}
      </div>
      <div className="grid gap-4 border-t pt-4 text-sm sm:grid-cols-2">
        <div>
          <p className="text-xs text-muted-foreground">Patient ID prefix</p>
          <p className="font-mono">{clinic.code}-00001</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Timezone</p>
          <p>{clinic.timezone} (IST)</p>
        </div>
      </div>
      {canEdit ? (
        <div className="flex justify-end">
          <Button type="submit" disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : null}
            Save changes
          </Button>
        </div>
      ) : null}
    </form>
  );
}
