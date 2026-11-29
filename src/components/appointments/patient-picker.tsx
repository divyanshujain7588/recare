"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Search, X } from "lucide-react";
import { searchPatientsAction } from "@/server/actions/clinic";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { formatMobile } from "@/lib/format";
import { cn } from "@/lib/utils";

export type PickedPatient = { id: string; patientCode: string; fullName: string; mobile: string };

/** Search-as-you-type patient selector backed by a server action (scoped to the user's clinic). */
export function PatientPicker({
  value,
  onChange,
  invalid,
  onRegisterNew,
}: {
  value: PickedPatient | null;
  onChange: (p: PickedPatient | null) => void;
  invalid?: boolean;
  onRegisterNew?: () => void;
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<PickedPatient[]>([]);
  const [loading, setLoading] = useState(false);
  // The query the current results belong to; null until the first search returns.
  const [resultsFor, setResultsFor] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const reqId = useRef(0);

  useEffect(() => {
    if (value || !open) return;
    const id = ++reqId.current;
    const t = setTimeout(async () => {
      setLoading(true);
      const res = await searchPatientsAction(q);
      if (id !== reqId.current) return;
      setLoading(false);
      setResults(res.ok ? res.data : []);
      setResultsFor(q);
      setActive(0);
    }, 200);
    return () => clearTimeout(t);
  }, [q, open, value]);

  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border bg-accent/50 px-3 py-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{value.fullName}</p>
          <p className="text-xs text-muted-foreground">
            {value.patientCode} · {formatMobile(value.mobile)}
          </p>
        </div>
        <Button type="button" variant="ghost" size="icon-sm" onClick={() => onChange(null)} aria-label="Change patient">
          <X />
        </Button>
      </div>
    );
  }

  const choose = (p: PickedPatient) => {
    onChange(p);
    setOpen(false);
    setQ("");
  };

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        // Open on click or typing, not on focus: dialogs auto-focus this field and the list would cover the form.
        onClick={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, results.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter" && resultsFor === q && results[active]) {
            e.preventDefault();
            choose(results[active]);
          }
        }}
        placeholder="Search by name, mobile or patient ID"
        className="pl-8"
        aria-invalid={invalid}
        role="combobox"
        aria-expanded={open}
        aria-controls="patient-results"
        aria-autocomplete="list"
      />
      {loading ? <Loader2 className="absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" /> : null}
      {open ? (
        <ul
          id="patient-results"
          role="listbox"
          className="absolute z-50 mt-1 max-h-64 w-full overflow-auto rounded-lg border bg-popover p-1 shadow-md"
        >
          {resultsFor !== q || loading ? (
            <li className="px-2 py-3 text-center text-sm text-muted-foreground">Searching…</li>
          ) : null}
          {resultsFor === q && !loading && results.length === 0 ? (
            <li className="px-2 py-3 text-center text-sm text-muted-foreground">
              No patients found.
              {onRegisterNew ? (
                <button type="button" className="ml-1 font-medium text-primary hover:underline" onMouseDown={onRegisterNew}>
                  Register new
                </button>
              ) : null}
            </li>
          ) : null}
          {(resultsFor === q && !loading ? results : []).map((p, i) => (
            <li key={p.id} role="option" aria-selected={i === active}>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(p);
                }}
                onMouseEnter={() => setActive(i)}
                className={cn("flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm", i === active && "bg-accent")}
              >
                <span className="truncate font-medium">{p.fullName}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {p.patientCode} · {formatMobile(p.mobile)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
