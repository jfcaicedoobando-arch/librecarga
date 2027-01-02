import { useId } from "react";
import { Files } from "lucide-react";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { formatDate } from "@/lib/formatters";
import type { MovimientoBBVA } from "../domain/conciliacionTypes";
import { limpiarConceptoBancario } from "../domain/conceptoBancario";
import { formatoImporteRevision } from "../domain/import/importesRevision";
import { useRepAgrupado } from "../hooks/useRepAgrupado";
import { DetalleRepAgrupado } from "./DetalleRepAgrupado";

const mxn = (importe: number) => formatoImporteRevision(importe, "MXN");
type Editor = ReturnType<typeof useRepAgrupado>;

export function RepAgrupado({ movimiento: m, moneda }: { movimiento: MovimientoBBVA; moneda: string }) {
  const { role, canEmitirFactura } = usePermissions();
  if (!canEmitirFactura || m.reintegroConciliado) return null;
  if (moneda !== "MXN" || m.origen !== "estado_cuenta" || m.abono <= 0 || m.cargo || m.deleted_at) return null;
  const sesion = captureAuthDataScope();
  if (!sesion.userId || sesion.organizationId !== m.organization_id || sesion.role !== role) return null;
  const clave = [sesion.generation, sesion.userId, sesion.organizationId, role, m.cuenta_bancaria_id, m.id,
    m.fecha, m.abono, m.estado_conciliacion, m.hash_dedupe, m.referencia, m.concepto];
  return <EditorRep key={clave.join("|")} movimiento={m} />;
}

function EditorRep({ movimiento }: { movimiento: MovimientoBBVA }) {
  const manual = /^manual-/i.test(movimiento.hash_dedupe);
  const editor = useRepAgrupado(movimiento, manual);
  const { abierto, ocupado, resultado, error, ejecutar, cerrar } = editor;
  return (
    <div className="space-y-1">
      <Button type="button" variant="outline" size="sm" className="h-auto min-h-11 w-full whitespace-normal" onClick={() => void ejecutar("consultar")}>
        <Files className="mr-2 h-4 w-4" aria-hidden /> {movimiento.repAgrupado ? "Consultar REP de facturas externas" : "REP de facturas externas"}
      </Button>
      <p className="text-body-sm text-muted-foreground">
        {movimiento.repAgrupado
          ? "Consulta el resultado del abono original. Si la emisión sigue en curso, se intentará recuperar el mismo REP."
          : "Prepara un REP para facturas del ERP anterior. Si ya lo autorizaste, al abrir se puede completar su aplicación."}
      </p>
      <FormDialogShell
        open={abierto} onOpenChange={o => { if (!o) cerrar(); }} busy={Boolean(ocupado)}
        icon={Files} title="REP de facturas externas" size="lg"
        description={`Abono del ${formatDate(movimiento.fecha)} · ${mxn(movimiento.abono)}`}
        footer={<PieRep editor={editor} />}
      >
        <p className="text-body-sm text-muted-foreground">
          ID del abono para MCP <code className="select-all break-all">{movimiento.id}</code>
        </p>
        {ocupado && <p role="status" className="text-body-sm text-muted-foreground">{progreso[ocupado]}</p>}
        {error && <p role="alert" className="text-body-sm text-destructive">{error}</p>}
        {resultado?.estado === "disponible" && <AdjuntarXml editor={editor} />}
        {resultado && "resumen" in resultado && <DetalleRepAgrupado resultado={resultado} />}
        {resultado?.estado === "previsualizado" && <Consentimiento editor={editor} manual={manual ? movimiento : null} />}
      </FormDialogShell>
    </div>
  );
}

const progreso = {
  consultar: "Consultando el REP de este abono…",
  previsualizar: "Validando los CFDI y sus saldos…",
  timbrar: "Solicitando un único REP. Espera la respuesta antes de salir.",
};

function PieRep({ editor }: { editor: Editor }) {
  const { resultado, ocupado, puedeTimbrar, cantidad, ejecutar, cerrar } = editor;
  const estado = resultado?.estado;
  const bloqueado = Boolean(ocupado);
  return <>
    <FormDialogCancelarBoton onCancelar={cerrar} disabled={bloqueado}>Cerrar</FormDialogCancelarBoton>
    {estado === "disponible" && (
      <Button type="button" disabled={bloqueado || !cantidad || editor.horaInvalida} onClick={() => void ejecutar("previsualizar")}>
        Previsualizar REP
      </Button>
    )}
    {estado === "previsualizado" && (
      <Button type="button" disabled={bloqueado || !puedeTimbrar} onClick={() => void ejecutar("timbrar")}>
        Timbrar un REP y aplicar
      </Button>
    )}
    {(!estado || estado === "reservado" || estado === "emitido") && (
      <Button type="button" disabled={bloqueado} onClick={() => void ejecutar("consultar")}>
        Consultar y recuperar
      </Button>
    )}
  </>;
}

function AdjuntarXml({ editor }: { editor: Editor }) {
  const id = useId();
  return (
    <div className="space-y-3 text-body-sm">
      <p>Este abono debe liquidar de 2 a 10 facturas PPD en MXN del mismo cliente con IVA del 16 %, sin serie y con folios numéricos distintos.</p>
      <p>Incluye los XML de las notas de crédito anteriores al pago. Se acepta una por factura, con relación 01.</p>
      <div className="space-y-2">
        <Label htmlFor={id + "-hora"}>Hora del abono (opcional)</Label>
        <Input id={id + "-hora"} type="text" className="w-40 max-w-full tabular-nums" autoComplete="off"
          placeholder="HH:mm:ss" value={editor.horaPago} disabled={Boolean(editor.ocupado)}
          aria-describedby={id + "-formato"} aria-invalid={editor.horaInvalida}
          onChange={e => editor.setHoraPago(e.currentTarget.value)} />
        <p id={id + "-formato"} className={editor.horaInvalida ? "text-destructive" : "text-muted-foreground"}>
          Usa la hora del comprobante en horario del centro de México (HH:mm:ss, 24 horas).
          Si se desconoce, deja el campo vacío para usar las 12:00:00.
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor={id}>XML de facturas y notas de crédito</Label>
        <div className="relative flex min-h-11 min-w-0 flex-wrap items-center gap-3 rounded-md border border-input bg-background px-3 py-2 focus-within:ring-2 focus-within:ring-ring">
          <span className="font-medium text-primary">{editor.cantidad ? "Cambiar XML" : "Elegir XML"}</span>
          <span className="text-muted-foreground" role="status" id={id + "-archivos"}>
            {editor.cantidad ? editor.cantidad + " XML listos para revisar" : "Sin archivos seleccionados"}
          </span>
          <Input id={id} type="file" className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            multiple accept=".xml,application/xml,text/xml" disabled={Boolean(editor.ocupado)}
            aria-describedby={id + "-ayuda " + id + "-archivos"} aria-invalid={Boolean(editor.error)} onChange={e => {
              editor.seleccionar(Array.from(e.currentTarget.files ?? []));
              e.currentTarget.value = "";
            }} />
        </div>
        <p className="text-muted-foreground" id={id + "-ayuda"}>
          Selecciona todos a la vez. Máximo 12 archivos UTF-8 de 256 KiB cada uno y 1 MiB en total.
        </p>
      </div>
      <p className="text-muted-foreground">La vista previa no timbra ni aplica el abono.</p>
    </div>
  );
}

function Consentimiento({ editor, manual }: { editor: Editor; manual: MovimientoBBVA | null }) {
  const id = useId();
  return (
    <div className="space-y-3">
      <Button type="button" variant="outline" size="sm" disabled={Boolean(editor.ocupado)} onClick={editor.cambiarDatos}>
        Cambiar XML u hora
      </Button>
      {manual && (
        <div className="space-y-2 rounded-md border p-3 text-body-sm [overflow-wrap:anywhere]">
          <p className="font-medium">Captura manual · Referencia {manual.referencia}</p>
          <p>{limpiarConceptoBancario(manual.concepto)}</p>
          <div className="flex items-start gap-3">
            <Checkbox id={id + "-banco"} checked={editor.cotejado} disabled={Boolean(editor.ocupado)}
              onCheckedChange={valor => editor.cotejar(valor === true)} />
            <Label htmlFor={id + "-banco"} className="text-body-sm leading-relaxed">
              Cotejé el depósito y el ordenante con el estado de cuenta bancario. Coinciden la fecha, el importe y la referencia.
            </Label>
          </div>
        </div>
      )}
      <div className="flex items-start gap-3 rounded-md bg-muted p-3">
        <Checkbox id={id} checked={editor.autorizado} disabled={Boolean(editor.ocupado)}
          onCheckedChange={valor => editor.autorizar(valor === true)} />
        <Label htmlFor={id} className="text-body-sm leading-relaxed">
          Revisé todos los REP en el SAT y en el ERP anterior. Confirmo que estas facturas no tienen pagos previos,
          sustituciones ni notas de crédito adicionales. Autorizo timbrar un solo REP y aplicar este abono.
        </Label>
      </div>
    </div>
  );
}
