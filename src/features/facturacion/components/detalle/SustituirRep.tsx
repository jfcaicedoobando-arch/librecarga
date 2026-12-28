import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Replace } from "lucide-react";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { getErrorMessage } from "@/lib/errors";
import { invalidarTrasRep } from "../../hooks/invalidarRep";
import { solicitarSustitucion, type AccionSustitucion, type VistaRep } from "../../services/sustitucionRep";

const instrucciones: Record<VistaRep["fase"], string> = {
  preparada: "Paso 1 de 2 · Confirma el importe recibido. El nuevo REP quedará relacionado con el original mediante la clave 04.",
  coincide: "El importe coincide con el cobro. Si necesitas corregir otro dato, solicita una revisión a Contabilidad.",
  emitiendo: "Falta confirmar el timbrado o validar el XML. Actualiza el estado. Si persiste, pide a Contabilidad que revise el intento.",
  sin_timbre: "El proveedor rechazó el timbrado. El original sigue vigente. Revisa los datos con Contabilidad.",
  emitido: "Paso 2 de 2 · XML verificado. Ambos REP están vigentes. Solicita cancelar únicamente el original con motivo 01.",
  cancelando: "Falta confirmar la cancelación y guardar el acuse. Actualiza el estado sin repetir la solicitud.",
  rechazada: "La cancelación fue rechazada o venció. Entrega ambos UUID a Contabilidad. No vuelvas a timbrar.",
  finalizada: "Sustitución completada. Se guardaron el XML nuevo y el acuse. El cobro y su conciliación se conservaron.",
};

interface Props {
  id: string;
  uuid: string;
  factura?: string;
  folio: string;
  cerrar: () => void;
}

function Comparacion({ v }: { v: VistaRep }) {
  return <div className="space-y-3">
    <div className="grid grid-cols-2 gap-3 rounded-lg border p-3 tabular-nums">
      <div><p className="text-label text-muted-foreground">REP original</p>
        <strong>{formatCurrency(v.anterior, v.moneda)} {v.moneda}</strong></div>
      <div><p className="text-label text-muted-foreground">Cobro recibido</p>
        <strong>{formatCurrency(v.recibido, v.moneda)} {v.moneda}</strong></div>
    </div>
    <p className="text-body-sm">{formatDate(v.fecha)} · Parcialidad {v.parcialidad} · Aplicado {formatCurrency(v.aplicado, v.divisa)} {v.divisa}
      {" · "}Saldo {formatCurrency(v.saldo, v.divisa)} {v.divisa}</p>
    <p className="text-body-sm">Equivalencia {v.equivalencia} {v.divisa} por {v.moneda}</p>
    <dl className="grid gap-1 break-all text-body-sm">
      <dt className="text-muted-foreground">Factura pagada</dt><dd>{v.factura}</dd>
      <dt className="text-muted-foreground">UUID original</dt><dd>{v.original}</dd>
      {v.sustituto && <><dt className="text-muted-foreground">UUID sustituto</dt><dd>{v.sustituto}</dd></>}
    </dl>
    <p role="status" className="rounded-lg bg-muted p-3 text-body-sm">{instrucciones[v.fase]}</p>
  </div>;
}

function useSustitucion({ id, uuid, factura }: Props) {
  const qc = useQueryClient();
  const [vista, setVista] = useState<VistaRep>();
  const [acepta, setAcepta] = useState(false);
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState(true);
  const pendiente = useRef(false);
  const ejecutar = useCallback(async (accion: AccionSustitucion, anterior?: VistaRep) => {
    if (pendiente.current) return;
    pendiente.current = true;
    setOcupado(true);
    setAcepta(false);
    setError("");
    try {
      const resultado = await solicitarSustitucion(id, uuid, accion, anterior);
      setVista(resultado);
      if (resultado.fase === "finalizada") invalidarTrasRep(qc, factura);
    } catch (e) {
      setError(getErrorMessage(e));
      setVista(undefined);
    } finally {
      pendiente.current = false;
      setOcupado(false);
    }
  }, [id, uuid, qc, factura]);
  useEffect(() => {
    let activo = true;
    void solicitarSustitucion(id, uuid, "vista").then(
      datos => { if (activo) setVista(datos); },
      e => { if (activo) setError(getErrorMessage(e)); },
    ).finally(() => { if (activo) setOcupado(false); });
    return () => { activo = false; };
  }, [id, uuid]);
  const consultar = error || ["emitiendo", "cancelando"].includes(vista?.fase ?? "");
  return { vista, acepta, setAcepta, error, ocupado, ejecutar, consultar };
}

export function SustituirRep(props: Props) {
  const { folio, cerrar } = props;
  const { vista, acepta, setAcepta, error, ocupado, ejecutar, consultar } = useSustitucion(props);

  const emitir = vista?.fase === "preparada";
  const cancelar = vista?.fase === "emitido";
  return <FormDialogShell open busy={ocupado} onOpenChange={open => { if (!open) cerrar(); }}
    icon={Replace} title={("Sustituir REP " + folio).trim()}
    description="Se conserva el mismo cobro, su saldo y el vínculo con el banco."
    footer={<>
      <Button variant="outline" type="button" disabled={ocupado} onClick={cerrar}>Cerrar</Button>
      {consultar && <Button type="button" disabled={ocupado} onClick={() => void ejecutar("consultar")}>Actualizar estado</Button>}
      {(emitir || cancelar) && <Button type="button" disabled={!acepta || ocupado} loading={ocupado}
        variant={cancelar ? "destructive" : "default"} onClick={() => void ejecutar(emitir ? "timbrar" : "cancelar", vista)}>
        {emitir ? "Timbrar sustituto" : "Solicitar cancelación del original"}
      </Button>}
    </>}>
    <div className="space-y-4">
      {ocupado && <p role="status">Verificando el comprobante…</p>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {vista && <Comparacion v={vista} />}
      {(emitir || cancelar) && <label className="flex items-start gap-3 text-body-sm">
        <Checkbox checked={acepta} disabled={ocupado} onCheckedChange={v => setAcepta(v === true)} />
        {emitir ? "Revisé los importes y la vigencia fiscal. Autorizo timbrar el REP sustituto."
          : "Verifiqué los dos UUID. Autorizo solicitar la cancelación del REP original."}
      </label>}
    </div>
  </FormDialogShell>;
}
