import { lazy, Suspense, type ReactNode, useId, useRef, useState } from "react";
import { AlertCircle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useBorradorRevision } from "../hooks/useBorradorRevision";
import { NotaRevision } from "./NotaRevision";
import { formatDate } from "@/lib/formatters";
import { RevertirVinculo } from "./RevertirVinculo";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  estadoRevision, naturalezas, soportes,
  type AccionBanco, type Bandeja, type Linea,
} from "../domain/evidencia";
import { formatoImporteRevision } from "../domain/import/importesRevision";
import { EncabezadoRevision } from "./ResumenRevisionBancaria";
import { TraspasoBanco } from "./ControlBanco";
import { TraspasoHistorico } from "./TraspasoHistorico";
import { HistorialBancario } from "./HistorialBancario";
import { useSoporteDeposito } from "../hooks/useExpedienteCobro";
import { CorregirLoteCobro } from "./CorregirLoteCobro";
import { DistribuirEvidencia } from "./DistribuirEvidencia";

const PagoHistorico = lazy(() => import("./PagoHistorico"));
const etiquetaClasificacion = (aclaracion: boolean) => aclaracion ? "Guardar aclaración" : "Guardar clasificación";
const admitePago = (l: Linea, distribuir: boolean, captura: boolean, aclaracion: boolean) =>
  distribuir && captura && !aclaracion && l.importe < 0 && !!l.statementId && !!l.version;

interface Props {
  volverAMovimientos?: () => void;
  descarga?: ReactNode;
  alRevisarTraspaso?: (activo: boolean) => void;
  editar?: (sucia: boolean) => void;
  captura?: ReactNode;
  cuenta: string;
  datos: Bandeja;
  linea: Linea;
  ocupado: boolean;
  enviar: (tipo: AccionBanco, datos: object) => void | Promise<boolean>;
}
const opcionales = (linea: Linea) => ({
  historica: !!linea.revision?.historica,
  relacionada: !!linea.revision?.contraparte,
});

function MarcaHistorica({ apertura, manual, asignar, bloqueada, traspaso, abono }: {
  apertura?: string | null; manual: boolean; asignar: (valor: boolean) => void; bloqueada: boolean;
  traspaso: boolean; abono: boolean;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <div data-clasificacion="" className="flex items-start gap-2">
        <Checkbox id={id} checked={!!apertura || manual} disabled={!!apertura || bloqueada}
          onCheckedChange={(v) => asignar(v === true)} />
        <Label htmlFor={id} className="font-normal leading-snug">Operación histórica para cotejar en LibrePaq</Label>
      </div>
      {apertura ? (
        <p className="rounded-md bg-muted p-3">
          Incluido en la apertura del {formatDate(apertura)}.{" "}
          {traspaso ? "Documenta el traspaso entre estados." : abono
            ? "Confirma el ordenante y la factura con Contabilidad."
            : "Confirma el beneficiario y el soporte con Contabilidad."}{" "}
          Guarda la evidencia sin registrar otro {abono ? "abono" : "cargo"}.
        </p>
      ) : manual && <p>Guarda la evidencia y coteja el registro con Contabilidad en LibrePaq sin duplicarlo.</p>}
    </div>
  );
}

function puedeClasificar(detalle: string, traspaso: boolean, aclaracion: boolean) {
  return !!detalle.trim() && (!traspaso || aclaracion);
}

function permiteCaptura(cerrado: boolean, relacionada: boolean, traspaso: boolean) {
  return !cerrado && !relacionada && !traspaso;
}

export function RevisarEvidencia({ cuenta, datos, linea: l, ocupado, enviar, captura, editar,
  volverAMovimientos, descarga, alRevisarTraspaso }: Props) {
  const natId = useId();
  const sopId = useId();
  const aclId = useId();
  const nota = useRef<HTMLTextAreaElement>(null);
  const anterior = l.revision ?? { naturaleza: naturalezas[0], soporte: soportes[0], aclaracion: false, detalle: "" };
  const [naturaleza, setNaturaleza] = useState(anterior.naturaleza);
  const [soporte, setSoporte] = useState(anterior.soporte);
  const [aclaracion, aclarar] = useState(anterior.aclaracion);
  const previas = opcionales(l);
  const [historica, asignarHistorica] = useState(previas.historica);
  const [detalle, setDetalle] = useState(anterior.detalle);
  const { marcar, capturar, editarSeccion } = useBorradorRevision(editar);
  const anotar = (v: string) => { marcar("detalle", v !== anterior.detalle); setDetalle(v); };
  const { relacionada } = previas;
  const traspaso = naturaleza === "Traspaso";
  const { baja, cerrado, completa, apertura, distribuir, requiereAclaracion, bloqueado } = estadoRevision(datos, l, ocupado, historica);
  const capturable = permiteCaptura(cerrado, relacionada, traspaso);
  const deposito = useSoporteDeposito(cuenta, l, detalle, distribuir && capturable, anotar);
  const formulario = (
    <div className="lc-editor space-y-3">
      <p className="font-medium">Clasificación y soporte</p>
      <p className="text-muted-foreground">Identifica la operación y su soporte. El despacho evalúa el tratamiento fiscal en LibrePaq.</p>
      <div data-clasificacion="" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor={natId}>Naturaleza</Label>
          <Select disabled={relacionada} value={naturaleza} onValueChange={v => { marcar("naturaleza", v !== anterior.naturaleza); setNaturaleza(v); }}>
            <SelectTrigger id={natId}><SelectValue /></SelectTrigger>
            <SelectContent>{naturalezas.map((x) => <SelectItem key={x} value={x}>{x}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor={sopId}>Soporte</Label>
          <Select disabled={relacionada} value={soporte} onValueChange={v => { marcar("soporte", v !== anterior.soporte); setSoporte(v); }}>
            <SelectTrigger id={sopId}><SelectValue /></SelectTrigger>
            <SelectContent>{soportes.map((x) => <SelectItem key={x} value={x}>{x}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="flex items-end gap-2 pb-2">
          <Checkbox id={aclId} disabled={relacionada} checked={aclaracion} onCheckedChange={(v) => { marcar("aclaracion", (v === true) !== anterior.aclaracion); aclarar(v === true); }} />
          <Label htmlFor={aclId} className="font-normal">En aclaración</Label>
        </div>
      </div>
      <MarcaHistorica apertura={apertura} manual={historica} asignar={v => { marcar("historica", v !== previas.historica); asignarHistorica(v); }}
        bloqueada={relacionada || !!l.vinculos.length} traspaso={traspaso} abono={l.importe > 0} />
      <NotaRevision ref={nota} detalle={detalle} anotar={anotar} />
      {traspaso && !historica && !cerrado && (
        <TraspasoBanco cuenta={cuenta} linea={l} moneda={datos.moneda} motivo={detalle} enviar={enviar} />
      )}
      {!relacionada && (
        <Button variant="outline" size="sm" disabled={!puedeClasificar(detalle, traspaso, aclaracion)}
          onClick={() => enviar("clasificar", { linea: l.id, versionLinea: l.versionLinea, naturaleza, soporte, aclaracion, detalle, historica })}>
          {etiquetaClasificacion(aclaracion)}
        </Button>
      )}
    </div>
  );
  return (
    <div className="min-w-0 space-y-3 text-body-sm" onChangeCapture={e => capturar(e, nota.current)}>
      {requiereAclaracion &&
        <p>Para aplicar, resuelve la aclaración y guarda la clasificación.</p>}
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
      <TraspasoHistorico cuenta={cuenta} linea={l} moneda={datos.moneda} cerrado={cerrado} ocupado={ocupado} editar={editarSeccion("traspaso")}
        volverAMovimientos={volverAMovimientos} alRevisarTraspaso={alRevisarTraspaso} descarga={descarga}
        soporte={<>
          <EncabezadoRevision linea={l} datos={datos} />
          <HistorialBancario linea={l} moneda={datos.moneda} cuenta={cuenta} movimientos={datos.movimientos} />
        </>}>
      {divisas => <>
      {deposito.lectura}
      <fieldset disabled={bloqueado} className="min-w-0 space-y-3">
        <legend className="sr-only">Acciones de revisión bancaria</legend>
        {completa ? (
          <details className="lc-section">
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
        {!divisas && admitePago(l, distribuir, capturable, aclaracion) && (
          <Suspense fallback={<p role="status">Cargando revisión del pago…</p>}>
            <PagoHistorico linea={l} cuenta={cuenta} moneda={datos.moneda} editar={editarSeccion("pago")} />
          </Suspense>
        )}
        {distribuir && (
          <DistribuirEvidencia {...deposito.props} cuenta={cuenta} captura={capturable && !divisas ? captura : null} editar={editarSeccion("reparto")}
            linea={l} datos={datos} enviar={enviar} detalle={detalle} aclaracion={aclaracion} irANota={() => nota.current?.focus()} />
        )}
        {deposito.abono && <CorregirLoteCobro linea={l} datos={datos} cuenta={cuenta} />}
      </fieldset>
      </>}
      </TraspasoHistorico>
    </div>
  );
}
