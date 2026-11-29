import { getActor } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { renderInvoicePdf } from "@/server/pdf/documents";
import { getInvoiceForPdf } from "@/server/services/billing";

/** Invoice PDF for Clinic Admin and Reception. Doctors get 403. Every download is audited. */
export async function GET(_req: Request, ctx: RouteContext<"/api/invoices/[id]/pdf">) {
  const actor = await getActor();
  if (!actor) return new Response("Not signed in", { status: 401 });
  const { id } = await ctx.params;
  try {
    const invoice = await getInvoiceForPdf(actor, id);
    const bytes = await renderInvoicePdf(invoice);
    return new Response(Buffer.from(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${invoice.invoiceNumber}.pdf"`,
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
