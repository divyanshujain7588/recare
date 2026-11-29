import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getSimChat, getSimPatient, isDemoMode, listDemoPatients } from "@/server/whatsapp/simulator";
import { WhatsAppSimulator } from "@/components/whatsapp/simulator";

export const metadata: Metadata = { title: "WhatsApp simulator (demo)" };

/** Internal demo tool: plays the patient's phone. 404 unless DEMO_MODE=true. */
export default async function WhatsAppSimulatorPage() {
  if (!isDemoMode()) notFound();
  const [patients, selected] = await Promise.all([listDemoPatients(), getSimPatient()]);
  const chat = selected ? await getSimChat(selected.id, selected.clinicId) : null;

  return (
    <WhatsAppSimulator
      patients={patients}
      selected={selected ? { id: selected.id, fullName: selected.fullName, patientCode: selected.patientCode, mobile: selected.mobile, clinicName: selected.clinic.name } : null}
      initialChat={chat}
      initialConsent={selected ? { whatsappConsent: selected.whatsappConsent, whatsappOptOutAt: selected.whatsappOptOutAt } : null}
    />
  );
}
