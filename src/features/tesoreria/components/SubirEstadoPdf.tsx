import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { getAuthSnapshot } from "@/lib/auth/authSnapshot";
import { periodoPdf, terminacionPdf, type CuentaPdf } from "../domain/estadoPdf";
import { inspeccionarPdf } from "../services/inspeccionarPdf";

type Inspeccion = Awaited<ReturnType<typeof inspeccionarPdf>>;
function useInspeccion(pdf: File | undefined) {
  const [resultado, modificar] = useState<{ archivo: File; lectura: Inspeccion }>();
  useEffect(() => {
    if (!pdf) return;
    const sesion = captureAuthOperationScope();
    let vigente = true;
    void inspeccionarPdf(pdf).then((lectura) => {
      if (vigente && sesion.isCurrent()) modificar({ archivo: pdf, lectura });
    });
    return () => { vigente = false; };
  }, [pdf]);
  return resultado && resultado.archivo === pdf ? resultado.lectura : undefined;
}

export function SubirEstadoPdf({ cuenta, mes, bloqueado, cargar }: {
  cuenta: CuentaPdf;
  mes: string;
  bloqueado: boolean;
  cargar: (archivo: File, desde: string, hasta: string) => void;
}) {
  const periodo = periodoPdf(mes);
  const [desde, iniciar] = useState(periodo.from);
  const [hasta, terminar] = useState(periodo.to);
  const [confirmado, confirmar] = useState(false);
  const valido = desde >= periodo.from && hasta <= periodo.to && desde <= hasta;
  const [pdf, elegir] = useState<File>();
  const inspeccion = useInspeccion(pdf);
  const empresa = titularPdf();
  const listo = !!pdf && valido && !!inspeccion?.pages;
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="max-w-full">
        Inicio del periodo
        <Input aria-label="Inicio del periodo" type="date" value={desde} min={periodo.from} max={periodo.to}
          disabled={bloqueado} onChange={(e) => { iniciar(e.currentTarget.value); confirmar(false); }} />
      </label>
      <label>
        Fin del periodo
        <Input aria-label="Fin del periodo" type="date" value={hasta} min={desde} max={periodo.to}
          disabled={bloqueado} onChange={(e) => { terminar(e.currentTarget.value); confirmar(false); }} />
      </label>
      <label className="max-w-full">
        Seleccionar PDF del banco (máximo 10 MB)
        <Input aria-label="Seleccionar PDF del banco (máximo 10 MB)" type="file" accept="application/pdf,.pdf" disabled={bloqueado}
          onChange={(e) => { elegir(e.currentTarget.files?.[0]); confirmar(false); }} />
      </label>
      {!valido && <p role="alert">Elige fechas del mes seleccionado en orden cronológico.</p>}
      {pdf && !inspeccion && <p role="status">Comprobando el PDF en este dispositivo…</p>}
      {inspeccion?.error && <p role="alert">{inspeccion.error} El archivo no se ha compartido.</p>}
      {listo && (
        <label className="flex w-full items-start gap-2 [overflow-wrap:anywhere]">
          <input type="checkbox" checked={confirmado} disabled={bloqueado}
            onChange={(e) => confirmar(e.target.checked)} />
          <span>Verifiqué en el PDF que corresponde a {empresa}, {cuenta.banco} con terminación {terminacionPdf(cuenta)},
            {" "}{cuenta.moneda}, del {desde} al {hasta}. Archivo {pdf.name} · {inspeccion.pages} páginas.</span>
        </label>
      )}
      <Button type="button" disabled={bloqueado || !listo || !confirmado}
        onClick={() => pdf && cargar(pdf, desde, hasta)}>
        Guardar y compartir PDF
      </Button>
    </div>
  );
}

function titularPdf() {
  return getAuthSnapshot().organizationName || "la empresa activa";
}
