import { getSimDocument, getSimPatient, isDemoMode } from "@/server/whatsapp/simulator";

/**
 * Opens a document sent in the simulated WhatsApp chat. Demo mode only.
 * The patient comes from the signed simulator cookie, and the message must belong to that patient's chat,
 * so one simulated patient can never open another patient's prescription or bill.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/demo/whatsapp/documents/[messageId]">) {
  if (!isDemoMode()) return new Response("Not found", { status: 404 });
  const patient = await getSimPatient();
  if (!patient) return new Response("Choose a demo patient first", { status: 401 });
  const { messageId } = await ctx.params;
  const doc = await getSimDocument(patient.id, messageId);
  if (!doc) return new Response("Document not found in this patient's chat", { status: 404 });
  return new Response(Buffer.from(doc.bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${doc.filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
