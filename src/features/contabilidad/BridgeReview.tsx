import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { type Detail, money } from "./bridge";
import { diagnosis } from "./diagnosis";
import { PilotBankStart, usePilotBankStart } from "./useBridgeView";

export function BridgeReviewScope({ pilotStart, children }: { pilotStart?: string; children: ReactNode }) {
  return (
    <PilotBankStart.Provider value={pilotStart}>
      <div className="space-y-4">{children}</div>
    </PilotBankStart.Provider>
  );
}

export function OpeningReview({ data }: { data: Detail }) {
  const pilotStart = usePilotBankStart();
  if (data.openAmount == null) return null;
  if (!pilotStart || !data.source?.startsWith("opening:")) {
    return <p>Saldo pendiente al inicio de la integración {money(data.openAmount, data.currency)}</p>;
  }
  if (data.state === "cancelled" || data.state === "excluded") return null;
  if (!data.date || data.state === "pending") return <p>Fecha e importe de apertura por verificar.</p>;
  const late = data.date > pilotStart;
  return (
    <Alert variant="warning">
      <AlertTriangle className="size-4" aria-hidden />
      <AlertTitle>Apertura de la cuenta al {late ? data.date : pilotStart}</AlertTitle>
      <AlertDescription className="space-y-1">
        {late && <p>
          La integración empieza el {pilotStart}. El saldo de arranque ya incluye la actividad anterior al {data.date}.
          Los movimientos de ese día se revisan por separado.
        </p>}
        <p>
          Compara el estado bancario con el mayor de LibrePaq al cierre del día anterior a la apertura.
          Si el saldo coincide en la moneda de la cuenta y en pesos, conserva solo la evidencia.
          Si difiere, revisa la cuenta, los movimientos previos y el tipo de cambio antes de aprobar la diferencia.
        </p>
      </AlertDescription>
    </Alert>
  );
}

export function ReviewAdvice({ data }: { data: Detail }) {
  const pilotStart = usePilotBankStart();
  if (pilotStart && data.source?.startsWith("opening:") && data.state === "active"
      && data.status === "linked" && !data.polizaId) {
    return <p>LibrePaq cotejó el saldo sin generar otra póliza. Conserva la evidencia del cotejo.</p>;
  }
  const advice = diagnosis(data);
  return advice ? <p>{advice}</p> : null;
}
