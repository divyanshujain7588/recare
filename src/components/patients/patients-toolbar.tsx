"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, UserPlus, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PatientFormDialog } from "./patient-form-dialog";

export function PatientsToolbar({ canCreate }: { canCreate: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [open, setOpen] = useState(params.get("new") === "1" && canCreate);

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    next.delete("page");
    next.delete("new");
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  };

  // Debounced search.
  useEffect(() => {
    const current = params.get("q") ?? "";
    if (q === current) return;
    const t = setTimeout(() => update({ q: q.trim() || null }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const hasFilters = !!(params.get("q") || params.get("gender") || params.get("consent"));

  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-center">
      <div className="relative flex-1 md:max-w-sm">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search name, mobile or patient ID"
          className="h-9 pl-8"
          aria-label="Search patients"
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={params.get("gender") ?? "all"} onValueChange={(v) => update({ gender: v === "all" ? null : v })}>
          <SelectTrigger className="h-9 w-36" aria-label="Filter by gender">
            <SelectValue>{({ FEMALE: "Female", MALE: "Male", OTHER: "Other" } as Record<string, string>)[params.get("gender") ?? ""] ?? "All genders"}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All genders</SelectItem>
            <SelectItem value="FEMALE">Female</SelectItem>
            <SelectItem value="MALE">Male</SelectItem>
            <SelectItem value="OTHER">Other</SelectItem>
          </SelectContent>
        </Select>
        <Select value={params.get("consent") ?? "all"} onValueChange={(v) => update({ consent: v === "all" ? null : v })}>
          <SelectTrigger className="h-9 w-44" aria-label="Filter by WhatsApp consent">
            <SelectValue>{({ yes: "Consent given", no: "No consent" } as Record<string, string>)[params.get("consent") ?? ""] ?? "Any WhatsApp consent"}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Any WhatsApp consent</SelectItem>
            <SelectItem value="yes">Consent given</SelectItem>
            <SelectItem value="no">No consent</SelectItem>
          </SelectContent>
        </Select>
        {hasFilters ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setQ("");
              router.replace(pathname);
            }}
          >
            <X /> Clear
          </Button>
        ) : null}
      </div>
      {canCreate ? (
        <div className="md:ml-auto">
          <Button className="h-9" onClick={() => setOpen(true)}>
            <UserPlus /> Register patient
          </Button>
          <PatientFormDialog
            open={open}
            onOpenChange={setOpen}
            onCreated={(p) => router.push(`/clinic/patients/${p.id}`)}
          />
        </div>
      ) : null}
    </div>
  );
}
