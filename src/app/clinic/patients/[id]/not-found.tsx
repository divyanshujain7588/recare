import Link from "next/link";
import { UserX } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";

export default function PatientNotFound() {
  return (
    <EmptyState
      icon={UserX}
      title="Patient not found"
      description="This patient does not exist or belongs to another clinic."
      action={
        <Button asChild variant="outline">
          <Link href="/clinic/patients">Back to patients</Link>
        </Button>
      }
    />
  );
}
