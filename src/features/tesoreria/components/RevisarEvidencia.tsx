import { type ReactNode, useId, useState } from "react";
import { AlertCircle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { formatDate } from "@/lib/formatters";
import { RevertirVinculo } from "./RevertirVinculo";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  bajaVinculada, fechaHistorica, naturalezas, resto, soportes,
  type AccionBanco, type Bandeja, type Linea,
} from "../domain/evidencia";
import { formatoImporteRevision } from "../domain/import/importesRevision";
import { TraspasoBanco } from "./ControlBanco";
import { HistorialBancario, ResumenVinculoBancario } from "./HistorialBancario";
import { DistribuirEvidencia } from "./DistribuirEvidencia";

interface Props {
  captura?: ReactNode;
  cuenta: string;
  datos: Bandeja;
  linea: Linea;
  ocupado: boolean;
  enviar: (tipo: AccionBanco, datos: object) => void | Promise<boolean>;
}
const periodoCerrado = (datos: Bandeja, linea: Linea) => !!datos.cierre && linea.fecha <= datos.cierre;
const opcionales = (linea: Linea) => ({
  historica: !!linea.revision?.historica,
  relacionada: !!linea.revision?.contraparte,
  aclaracion: !!linea.revision?.aclaracion,
});

function estadoRevision(datos: Bandeja, linea: Linea, ocupado: boolean) {
  const baja = bajaVinculada(linea);
  const cerrado = periodoCerrado(datos, linea);
  const completa = linea.vinculos.length > 0 && !resto(linea) && !baja;
  const previaAlInicio = fechaHistorica(datos, linea.fecha);
  const distribuible = !baja && !previaAlInicio && !completa;
  return { baja, cerrado, completa, previaAlInicio, distribuible, bloqueado: ocupado || cerrado };
}

function MarcaHistorica({ previa, manual, asignar, bloqueada }: {
  previa: boolean; manual: boolean; asignar: (valor: boolean) => void; bloqueada: boolean;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <div className="flex items-start gap-2">
        <Checkbox id={id} checked={previa || manual} disabled={previa || bloqueada}
          onCheckedChange={(v) => asignar(v === true)} />
        <Label htmlFor={id} className="font-normal leading-snug">Operación histórica para cotejar en LibrePaq</Label>
      </div>
      {previa && (
        <p className="text-body-sm text-muted-foreground">
          El saldo de apertura ya incluye la actividad previa al inicio operativo. Si el cobro está sin cuenta o
          aparece en otra, pide al despacho cotejar el depósito, la factura, el REP y la póliza antes de corregir.
          Evita registrar otro abono. Puedes documentar un traspaso entre estados sin aplicar dinero al auxiliar.
        </p>
      )}
      {(previa || manual) && (
        <p className="text-body-sm text-muted-foreground">
          Conserva la evidencia aquí y coteja el registro previo con el despacho en LibrePaq sin duplicarlo en LibreCarga.
        </p>
      )}
    </div>
  );
}

function Encabezado({ linea: l, datos }: Pick<Props, "linea" | "datos">) {
  return (
    <>
      <p className="font-medium tabular-nums [overflow-wrap:anywhere]">
        {l.concepto && <span className="block">{l.concepto}</span>}
        {formatDate(l.fecha)}{l.referencia && <> · <span className="font-mono">{l.referencia}</span></>}
        {" · "}{l.importe < 0 ? "Cargo" : "Abono"} {formatoImporteRevision(Math.abs(l.importe), datos.moneda)}
        {l.ocurrencia > 1 && ` · ocurrencia ${l.ocurrencia}`}
      </p>
      <p className="text-body-sm text-muted-foreground [overflow-wrap:anywhere]">Original · {l.archivo}</p>
    </>
  );
}

function permiteCaptura(cerrado: boolean, relacionada: boolean, traspaso: boolean) {
  return !cerrado && !relacionada && !traspaso;
}

export function RevisarEvidencia({ cuenta, datos, linea: l, ocupado, enviar, captura }: Props) {
  const natId = useId();
  const sopId = useId();
  const aclId = useId();
  const detId = useId();
  const anterior = l.revision ?? { naturaleza: naturalezas[0], soporte: soportes[0], aclaracion: false, detalle: "" };
  const [naturaleza, setNaturaleza] = useState(anterior.naturaleza);
  const [soporte, setSoporte] = useState(anterior.soporte);
  const [aclaracion, aclarar] = useState(anterior.aclaracion);
  const previas = opcionales(l);
  const [historica, asignarHistorica] = useState(previas.historica);
  const [detalle, anotar] = useState(anterior.detalle);
  const relacionada = previas.relacionada;
  const traspaso = naturaleza === "Traspaso";
  const { baja, cerrado, completa, previaAlInicio, distribuible, bloqueado } = estadoRevision(datos, l, ocupado);
  const formulario = (
    <div className="space-y-3">
      <p className="font-medium">Clasificación y soporte</p>
      <p className="text-muted-foreground">Identifica la operación y su soporte. El despacho evalúa el tratamiento fiscal en LibrePaq.</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor={natId}>Naturaleza</Label>
          <Select disabled={relacionada} value={naturaleza} onValueChange={setNaturaleza}>
            <SelectTrigger id={natId}><SelectValue /></SelectTrigger>
            <SelectContent>{naturalezas.map((x) => <SelectItem key={x} value={x}>{x}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor={sopId}>Soporte</Label>
          <Select disabled={relacionada} value={soporte} onValueChange={setSoporte}>
            <SelectTrigger id={sopId}><SelectValue /></SelectTrigger>
            <SelectContent>{soportes.map((x) => <SelectItem key={x} value={x}>{x}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="flex items-end gap-2 pb-2">
          <Checkbox id={aclId} disabled={relacionada} checked={aclaracion} onCheckedChange={(v) => aclarar(v === true)} />
          <Label htmlFor={aclId} className="font-normal">En aclaración</Label>
        </div>
      </div>
      <MarcaHistorica previa={previaAlInicio} manual={historica} asignar={asignarHistorica} bloqueada={relacionada || !!l.vinculos.length} />
      <div className="space-y-1">
        <Label htmlFor={detId}>Justificación, orden o referencia del soporte</Label>
        <Textarea rows={3} id={detId} value={detalle} onChange={(e) => anotar(e.target.value)} />
      </div>
      {traspaso && !historica && !cerrado && (
        <TraspasoBanco cuenta={cuenta} linea={l} moneda={datos.moneda} motivo={detalle} enviar={enviar} />
      )}
      {!relacionada && (
        <Button variant="outline" size="sm" disabled={!detalle.trim() || (traspaso && !aclaracion)}
          onClick={() => enviar("clasificar", { linea: l.id, versionLinea: l.versionLinea, naturaleza, soporte, aclaracion, detalle, historica })}>
          Guardar clasificación
        </Button>
      )}
    </div>
  );
  return (
    <div className="min-w-0 space-y-3 rounded-md border p-3 text-body-sm">
      <Encabezado linea={l} datos={datos} />
      {previas.aclaracion && <p>Para aplicar, resuelve la aclaración y guarda la clasificación.</p>}
      {cerrado && <p>Periodo cerrado</p>}
      {baja && (
        <Alert variant="destructive">
          <AlertCircle className="size-4" aria-hidden />
          <AlertDescription>
            Un apunte vinculado se dio de baja el {formatDate(baja)}. Revisa el historial y el comprobante con el despacho.
            Si procede, revierte el vínculo con justificación antes de volver a distribuir el importe.
          </AlertDescription>
        </Alert>
      )}
      <ResumenVinculoBancario linea={l} moneda={datos.moneda} />
      <HistorialBancario linea={l} moneda={datos.moneda} cuenta={cuenta} movimientos={datos.movimientos} />
      <fieldset disabled={bloqueado} className="min-w-0 space-y-3">
        <legend className="sr-only">Acciones de revisión bancaria</legend>
        {completa ? (
          <details className="rounded-md border p-3">
            <summary className="flex min-h-11 cursor-pointer items-center font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0">Revisar clasificación y soporte</summary>
            <div className="mt-3">{formulario}</div>
          </details>
        ) : formulario}
        {l.vinculos.map((v) => {
          const registro = l.historial?.find(r => r.id === v.id);
          const referencia = registro?.referencia || l.referencia || l.concepto;
          return (
            <div key={v.id} className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
              <span className="tabular-nums text-muted-foreground [overflow-wrap:anywhere]">
                <span className="font-mono">{referencia}</span> · {formatoImporteRevision(v.importe, datos.moneda)}
                {l.vinculos.length > 1 && <> · <span className="font-mono">{v.id.slice(0, 8)}</span></>}
              </span>
              <RevertirVinculo vinculo={v} referencia={referencia} moneda={datos.moneda} bloqueado={bloqueado}
                revertir={async (motivo) => Boolean(await enviar("revertir", { partidas: [{ vinculo: v.id, motivo }] }))} />
            </div>
          );
        })}
        {distribuible && !historica && (
          <DistribuirEvidencia captura={permiteCaptura(cerrado, relacionada, traspaso) ? captura : null} linea={l} datos={datos} enviar={enviar} detalle={detalle} aclaracion={aclaracion} />
        )}
      </fieldset>
    </div>
  );
}
