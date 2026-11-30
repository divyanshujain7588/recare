"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { createPatientAction } from "@/server/actions/clinic";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Gender = "MALE" | "FEMALE" | "OTHER";
const EMPTY = { fullName: "", mobile: "", ageYears: "", gender: "" as Gender | "" };

/**
 * One-line registration, like writing a row in an Excel sheet or register book:
 * name, mobile, age, gender, Enter. The patient ID is made automatically. WhatsApp is on by default.
 */
export function QuickAddPatient() {
  const router = useRouter();
  const nameRef = useRef<HTMLInputElement>(null);
  const [v, setV] = useState(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, startTransition] = useTransition();
  const params = useSearchParams();

  // Opened from the phone "+" menu (?add=1): jump straight to the name field.
  useEffect(() => {
    if (params.get("add") === "1") nameRef.current?.focus();
  }, [params]);

  const set = (k: keyof typeof EMPTY, value: string) => {
    setV((s) => ({ ...s, [k]: value }));
    setErrors((e) => ({ ...e, [k]: "" }));
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (!v.gender) local.gender = "Pick M, F or O";
    if (v.ageYears === "") local.ageYears = "Age";
    startTransition(async () => {
      const res = await createPatientAction({
        fullName: v.fullName,
        mobile: v.mobile,
        gender: v.gender || undefined,
        ageMode: "age",
        ageYears: v.ageYears === "" ? undefined : Number(v.ageYears),
        whatsappConsent: true,
      });
      if (!res.ok) {
        setErrors({ ...local, ...(res.fieldErrors ?? {}) });
        toast.error(res.error);
        return;
      }
      toast.success(`${res.data.fullName} added`, { description: `Patient ID ${res.data.patientCode}` });
      setV(EMPTY);
      setErrors({});
      router.refresh();
      nameRef.current?.focus();
    });
  };

  const field = (k: string) => cn(errors[k] && "border-destructive focus-visible:ring-destructive/30");

  return (
    <form onSubmit={submit} noValidate className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_5rem_auto_auto] sm:items-start" aria-label="Quick add patient">
      <div className="col-span-2 sm:col-span-1">
        <Input ref={nameRef} value={v.fullName} onChange={(e) => set("fullName", e.target.value)} placeholder="Patient name" aria-label="Patient name" className={field("fullName")} autoComplete="off" />
        {errors.fullName ? <p className="mt-1 text-xs text-destructive">{errors.fullName}</p> : null}
      </div>
      <div className="col-span-2 sm:col-span-1">
        <Input value={v.mobile} onChange={(e) => set("mobile", e.target.value)} placeholder="Mobile (10 digits)" aria-label="Mobile" inputMode="numeric" maxLength={14} className={field("mobile")} autoComplete="off" />
        {errors.mobile ? <p className="mt-1 text-xs text-destructive">{errors.mobile}</p> : null}
      </div>
      <div>
        <Input value={v.ageYears} onChange={(e) => set("ageYears", e.target.value.replace(/\D/g, "").slice(0, 3))} placeholder="Age" aria-label="Age in years" inputMode="numeric" className={field("ageYears")} />
      </div>
      <div className="flex gap-1" role="group" aria-label="Gender">
        {(["MALE", "FEMALE", "OTHER"] as const).map((g) => (
          <Button
            key={g}
            type="button"
            variant={v.gender === g ? "default" : "outline"}
            className={cn("w-10 px-0", errors.gender && v.gender !== g && "border-destructive")}
            aria-pressed={v.gender === g}
            aria-label={g === "MALE" ? "Male" : g === "FEMALE" ? "Female" : "Other"}
            onClick={() => set("gender", g)}
          >
            {g[0]}
          </Button>
        ))}
      </div>
      <Button type="submit" disabled={pending} className="col-span-2 sm:col-span-1">
        {pending ? <Loader2 className="animate-spin" /> : <Plus />}
        Add patient
      </Button>
    </form>
  );
}
