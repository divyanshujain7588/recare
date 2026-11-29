import { getActor } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { renderPrescriptionPdf } from "@/server/pdf/documents";
import { getPrescriptionForPdf } from "@/server/services/prescriptions";

/** Doctor-only prescription PDF. Reception and admin get 403; other clinics get 404. Every download is audited. */
export async function GET(_req: Request, ctx: RouteContext<"/api/prescriptions/[id]/pdf">) {
  const actor = await getActor();
  if (!actor) return new Response("Not signed in", { status: 401 });
  const { id } = await ctx.params;
  try {
    const rx = await getPrescriptionForPdf(actor, id);
    const bytes = await renderPrescriptionPdf(rx);
    return new Response(Buffer.from(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="prescription-${rx.patient.patientCode}-v${rx.version}.pdf"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    if (err instanceof AppError) {
      const status = err.code === "FORBIDDEN" ? 403 : err.code === "NOT_FOUND" ? 404 : 409;
      return new Response(err.message, { status });
    }
    throw err;
  }
}
