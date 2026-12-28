import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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

function rangoPdfValido(args: {
  desde: string; hasta: string; from: string; to: string; desdeInvalido: boolean; hastaInvalido: boolean;
}) {
  return !args.desdeInvalido && !args.hastaInvalido && Boolean(args.desde) && Boolean(args.hasta)
    && args.desde >= args.from && args.hasta <= args.to && args.desde <= args.hasta;
}

export function SubirEstadoPdf({ cuenta, mes, bloqueado, cargar }: {
  cuenta: CuentaPdf;
  mes: string;
  bloqueado: boolean;
  cargar: (archivo: File, desde: string, hasta: string) => void;
}) {
  const desdeId = useId();
  const hastaId = useId();
  const fileId = useId();
  const confirmId = useId();
  const periodo = periodoPdf(mes);
  const [desde, iniciar] = useState(periodo.from);
  const [hasta, terminar] = useState(periodo.to);
  const [desdeInvalido, setDesdeInvalido] = useState(false);
  const [hastaInvalido, setHastaInvalido] = useState(false);
  const [confirmado, confirmar] = useState(false);
  const valido = rangoPdfValido({ desde, hasta, from: periodo.from, to: periodo.to, desdeInvalido, hastaInvalido });
  const [pdf, elegir] = useState<File>();
  const inspeccion = useInspeccion(pdf);
  const empresa = titularPdf();
  const listo = !!pdf && valido && !!inspeccion?.pages;
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="max-w-full space-y-1">
        <Label htmlFor={desdeId}>Inicio del periodo</Label>
        <DatePickerMx
          id={desdeId}
          aria-label="Inicio del periodo"
          value={desde}
          calendarMin={periodo.from}
          calendarMax={periodo.to}
          disabled={bloqueado}
          onInvalidChange={setDesdeInvalido}
          onChange={(v) => { iniciar(v); confirmar(false); }}
        />
      </div>
      <div className="max-w-full space-y-1">
        <Label htmlFor={hastaId}>Fin del periodo</Label>
        <DatePickerMx
          id={hastaId}
          aria-label="Fin del periodo"
          value={hasta}
          calendarMin={desde}
          calendarMax={periodo.to}
          disabled={bloqueado}
          onInvalidChange={setHastaInvalido}
          onChange={(v) => { terminar(v); confirmar(false); }}
        />
      </div>
      <div className="max-w-full space-y-1">
        <Label htmlFor={fileId}>Seleccionar PDF del banco (máximo 10 MB)</Label>
        <Input id={fileId} aria-label="Seleccionar PDF del banco (máximo 10 MB)" type="file" accept="application/pdf,.pdf" disabled={bloqueado}
          onChange={(e) => { elegir(e.currentTarget.files?.[0]); confirmar(false); }} />
      </div>
      {!valido && <p role="alert" className="text-body-sm text-destructive">Elige fechas del mes seleccionado en orden cronológico.</p>}
      {pdf && !inspeccion && <p role="status" className="text-body-sm text-muted-foreground">Comprobando el PDF en este dispositivo…</p>}
      {inspeccion?.error && <p role="alert" className="text-body-sm text-destructive">{inspeccion.error} El archivo no se ha compartido.</p>}
      {listo && (
        <div className="flex w-full items-start gap-2 [overflow-wrap:anywhere]">
          <Checkbox id={confirmId} checked={confirmado} disabled={bloqueado}
            onCheckedChange={(v) => confirmar(v === true)} />
          <Label htmlFor={confirmId} className="font-normal leading-snug">
            Verifiqué en el PDF que corresponde a {empresa}, {cuenta.banco} con terminación {terminacionPdf(cuenta)},
            {" "}{cuenta.moneda}, del {desde} al {hasta}. Archivo {pdf.name} · {inspeccion.pages} páginas.
          </Label>
        </div>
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
