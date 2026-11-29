import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, Construction } from "lucide-react";
import { requirePageAccess } from "@/lib/auth/session";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DOCTOR_SECTIONS } from "../sections";

export async function generateMetadata({ params }: PageProps<"/doctor/[section]">): Promise<Metadata> {
  const { section } = await params;
  return { title: DOCTOR_SECTIONS.find((s) => s.slug === section)?.label ?? "Doctor Panel" };
}

export default async function DoctorSectionPage({ params }: PageProps<"/doctor/[section]">) {
  await requirePageAccess("doctorPanel.access");
  const { section } = await params;
  const s = DOCTOR_SECTIONS.find((x) => x.slug === section);
  if (!s) notFound();

  return (
    <>
      <PageHeader title={s.label} description={s.description} />
      <Card className="max-w-2xl">
        <CardContent className="flex flex-col items-start gap-4 py-2">
          <span className="flex size-10 items-center justify-center rounded-full bg-accent text-accent-foreground">
            <Construction className="size-5" />
          </span>
          <div>
            <p className="font-medium">Coming in Phase 2</p>
            <p className="mt-1 text-sm text-muted-foreground">This section is planned and its data model is ready. It will include:</p>
          </div>
          <ul className="space-y-2 text-sm">
            {s.features.map((f) => (
              <li key={f} className="flex items-center gap-2">
                <CheckCircle2 className="size-4 text-muted-foreground" /> {f}
              </li>
            ))}
          </ul>
          <Button asChild variant="outline">
            <Link href="/doctor/dashboard">Back to dashboard</Link>
          </Button>
        </CardContent>
      </Card>
    </>
  );
}
