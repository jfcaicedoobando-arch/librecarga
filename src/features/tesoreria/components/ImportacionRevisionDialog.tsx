import { useEffect, useMemo, useState } from "react";
import { FileSpreadsheet } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogFooter } from "@/components/shared/FormDialogFooter";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { DataTable } from "@/components/shared/DataTable";
import { formatDate } from "@/lib/formatters";
import { formatoImporteRevision, importesRevision } from "../domain/import/importesRevision";
import type { ImportacionPendiente } from "@/features/tesoreria/hooks/useImportarEstadoCuenta";
import { columnasRevisionImportacion } from "./ImportacionRevisionColumns";

interface Props {
  revision: ImportacionPendiente | null;
  confirmando: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}
const FORM_ID = "form-importacion-revision";

function AvisosRevision({ requiereRevision, hayImporteDistinto }: {
  requiereRevision: boolean;
  hayImporteDistinto: boolean;
}) {
  return <>
    {requiereRevision && <p className="text-body-sm text-muted-foreground">
      Consulta «Coincidencias que requieren revisión» antes de confirmar.
    </p>}
    {hayImporteDistinto && <p role="alert" className="text-body-sm text-destructive">
      Un importe del archivo difiere de un movimiento existente. Resuelve la diferencia antes de importar.
    </p>}
  </>;
}

export function ImportacionRevisionDialog({ revision, confirmando, onConfirm, onCancel }: Props) {
  const [coincidenciasRevisadas, setCoincidenciasRevisadas] = useState(false);
  const [precisionConfirmada, setPrecisionConfirmada] = useState(false);
  useEffect(() => {
    setCoincidenciasRevisadas(false);
    setPrecisionConfirmada(false);
  }, [revision]);
  const importes = useMemo(() => importesRevision(revision?.resumen.filas ?? []), [revision]);
  const columns = useMemo(() => columnasRevisionImportacion(revision?.cuenta.moneda ?? "MXN"), [revision?.cuenta.moneda]);
  if (!revision) return null;
  const { cuenta, resumen: r } = revision;
  if(revision.original)return <Recibir revision={revision} confirmando={confirmando} onCancel={onCancel} onConfirm={onConfirm}/>;
  const requiereRevision = r.vinculables > 0 || r.ambiguas > 0;
  const hayImporteDistinto = r.filas.some((fila) => fila.estado === "Importe distinto");
  const bloqueado = confirmando || hayImporteDistinto || (requiereRevision && !coincidenciasRevisadas)
    || (importes.precisionAdicional && !precisionConfirmada);
  return <FormDialogShell open onOpenChange={(open) => { if (!open && !confirmando) onCancel(); }}
    icon={FileSpreadsheet} title="Revisar importación bancaria" size="xl" formId={FORM_ID}
    description="Revisa el destino y los movimientos interpretados. El archivo todavía no se ha guardado."
    onSubmit={(e) => { e.preventDefault(); if (!bloqueado) onConfirm(); }}
    footer={<FormDialogFooter formId={FORM_ID} onCancel={onCancel} confirmLabel="Confirmar importación"
      loading={confirmando} disabled={bloqueado} />}>
    <FormDialogSection title="Archivo y cuenta de destino" cols={1}>
      <p className="text-body break-all">{revision.archivo}</p>
      <p className="text-body font-medium">{cuenta.banco} · {cuenta.alias} · {cuenta.moneda}</p>
      <p className="text-body-sm text-muted-foreground">Fechas interpretadas: {formatDate(r.desde)} a {formatDate(r.hasta)}.</p>
      <p className="text-body-sm">
        {r.filas.length} filas: {r.nuevas} nuevas{r.ambiguas > 0 && ` (con coincidencia ambigua: ${r.ambiguas})`},
        {" "}{r.duplicadas} duplicadas y {r.vinculables} vinculables.
      </p>
      <AvisosRevision requiereRevision={requiereRevision} hayImporteDistinto={hayImporteDistinto} />
      <p className="text-body-sm tabular-nums">
        Totales del archivo: cargos {formatoImporteRevision(importes.cargos, cuenta.moneda)}
        {" · "}abonos {formatoImporteRevision(importes.abonos, cuenta.moneda)}
        {" · "}neto {formatoImporteRevision(importes.neto, cuenta.moneda)}.
      </p>
      {revision.sinImporte > 0 && <p className="text-body-sm text-muted-foreground">{revision.sinImporte} filas sin importe se omitirán.</p>}
    </FormDialogSection>
    <FormDialogSection title="Movimientos interpretados" cols={1}>
      <DataTable columns={columns} data={r.filas} rowKey={(f) => f.movimiento.hash_dedupe} emptyMessage="No hay movimientos para importar." />
    </FormDialogSection>
    {importes.precisionAdicional && <FormDialogSection title="Precisión de los importes" cols={1}>
      <div className="flex items-start gap-2">
        <Checkbox id="importacion-precision-confirmada" checked={precisionConfirmada} disabled={confirmando}
          onCheckedChange={(valor) => setPrecisionConfirmada(valor === true)} />
        <Label htmlFor="importacion-precision-confirmada">
          Revisé los decimales adicionales. Confirmo guardar los importes tal como aparecen.
        </Label>
      </div>
    </FormDialogSection>}
    {requiereRevision && <FormDialogSection title="Coincidencias que requieren revisión" cols={1}>
      {r.vinculables > 0 && <p className="text-body-sm">{r.vinculables} filas coinciden de forma única con cobros internos. Al confirmar sustituirán su movimiento por la información del banco, conservando el vínculo y sin duplicar el dinero.</p>}
      {r.ambiguas > 0 && <p className="text-body-sm text-warning">{r.ambiguas} filas tienen varias coincidencias. Se importarán como nuevas, sin vincularlas automáticamente. Cancela y corrige el archivo si no corresponde.</p>}
      <div className="flex items-start gap-2"><Checkbox id="importacion-coincidencias-revisadas" checked={coincidenciasRevisadas}
        disabled={confirmando} onCheckedChange={(v) => setCoincidenciasRevisadas(v === true)} />
        <Label htmlFor="importacion-coincidencias-revisadas">Revisé las coincidencias y confirmo el tratamiento descrito.</Label>
      </div>
    </FormDialogSection>}
  </FormDialogShell>;
}

function Recibir({revision,confirmando,onConfirm,onCancel}:Props & {revision:ImportacionPendiente}){
 const {cuenta,resumen:r}=revision;
 const importes=importesRevision(r.filas);
    return <FormDialogShell open onOpenChange={v=>{if(!v&&!confirmando)onCancel();}}
    busy={confirmando}
    icon={FileSpreadsheet} title="Recibir estado bancario" size="lg" formId={FORM_ID}
    description="Solo se conservará la evidencia. No se crean pagos, pólizas ni movimientos de saldo."
    onSubmit={e=>{e.preventDefault();if(!confirmando&&!importes.precisionAdicional)onConfirm();}}
    footer={<FormDialogFooter formId={FORM_ID} onCancel={onCancel} confirmLabel="Guardar evidencia" loading={confirmando} disabled={importes.precisionAdicional}/>}>
    <p className="tabular-nums">{revision.archivo} · {cuenta.alias} · {cuenta.moneda} · {formatDate(r.desde)} a {formatDate(r.hasta)}</p>
    <p className="tabular-nums">{r.filas.length} movimientos · Cargos {formatoImporteRevision(importes.cargos,cuenta.moneda)} · Abonos {formatoImporteRevision(importes.abonos,cuenta.moneda)} · {revision.sinImporte} sin importe omitidos</p>
    {importes.precisionAdicional && <p role="alert" className="text-body-sm text-destructive">Verifica los importes con más de dos decimales.</p>}
    <div className="max-h-72 overflow-auto overscroll-contain tabular-nums">{r.filas.map(({movimiento:m})=><p key={m.hash_dedupe}>{formatDate(m.fecha)} · {m.referencia} {m.concepto} · {formatoImporteRevision(m.abono - m.cargo,cuenta.moneda)}</p>)}</div>
  </FormDialogShell>;
}
