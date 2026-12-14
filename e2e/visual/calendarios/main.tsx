import { useState } from "react";
import { createRoot } from "react-dom/client";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { DateTimePickerMx } from "@/components/ui/date-time-picker-mx";
import { Toaster } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { ThemeProvider } from "@/lib/contexts/ThemeContext";
import { notifyWarning } from "@/lib/ui/appFeedback.notices";
import "../index.css";

export function Calendarios() {
  const [pago, setPago] = useState("2026-10-10");
  const [cita, setCita] = useState("2026-10-10T13:45");
  return <main className="mx-auto max-w-md space-y-4 p-4">
    <h1>Control de fechas</h1>
    <label htmlFor="pago">Fecha de pago</label>
    <DatePickerMx id="pago" value={pago} onChange={setPago} avisarInhabil
      calendarLabel="Calendario de pago" min="2026-10-08" max="2026-10-18" />
    <label htmlFor="cita">Fecha de entrega</label>
    <DateTimePickerMx id="cita" value={cita} onChange={setCita} avisarInhabil />
    <label htmlFor="corte">Corte confirmado</label>
    <DatePickerMx id="corte" value="2026-10-15" onChange={setPago} calendarLabel="Calendario de corte" readOnly />
    <Button onClick={() => notifyWarning(undefined, {
      title: "Verifica la fecha", description: "El sábado es inhábil.", duration: 30000,
    })}>Mostrar aviso</Button>
    <Toaster />
  </main>;
}

createRoot(document.getElementById("root")!).render(<ThemeProvider><Calendarios /></ThemeProvider>);
