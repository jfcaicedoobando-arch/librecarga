import { useId, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatFechaHoraTexto } from "@/lib/formatters";
import type { DetalleFx, PropuestaFx, VistaFx } from "../domain/traspasoHistorico";
import type { DecisionFx } from "../services/traspasoHistorico";
import { ResumenTraspasoHistorico } from "./ResumenTraspasoHistorico";

interface Acciones {
  decidir: (decision: DecisionFx) => void;
  editar?: (sucia: boolean) => void;
  volver: () => void;
}

function Motivo({ revertir, recuperado, autorizar, editar, cancelar }: {
  cancelar: () => void;
  revertir?: boolean; recuperado?: boolean; autorizar: (motivo: string) => void; editar: Acciones["editar"];
}) {
  const id = useId();
  const [motivo, escribir] = useState("");
  const [revisado, revisar] = useState(false);
  const valido = motivo.trim().length >= 20;
  return (
    <>
      <div className="space-y-1">
        <Label htmlFor={id}>{revertir ? "Motivo de la reversión" : "Motivo del registro"}</Label>
        <Textarea id={id} rows={2} maxLength={400} value={motivo} aria-describedby={id + "-ayuda"}
          onChange={e => { escribir(e.target.value); revisar(false); editar?.(true); }} />
        <p className="text-body-sm text-muted-foreground" id={id + "-ayuda"}>Describe el motivo con 20 a 400 caracteres.</p>
      </div>
      <Confirmacion revertir={revertir} recuperado={recuperado} marcado={revisado} marcar={revisar} />
      <div className="flex flex-wrap gap-3">
        <Button type="button" className="h-auto whitespace-normal" variant={revertir ? "destructive" : "default"}
          disabled={!revisado || !valido} onClick={() => autorizar(motivo.trim())}>
          {revertir ? "Confirmar reversión conjunta" : recuperado ? "Completar vínculos" : "Registrar y vincular"}
        </Button>
        <Button type="button" variant="outline" onClick={cancelar}>
          {revertir ? "Conservar traspaso" : "Volver sin registrar"}
        </Button>
      </div>
    </>
  );
}

function Confirmacion({ marcado, marcar, revertir, recuperado }: {
  marcado: boolean; marcar: (v: boolean) => void; revertir?: boolean; recuperado?: boolean;
}) {
  const id = useId();
  const registro = recuperado
    ? "Verifiqué el traspaso, las dos cuentas y los vínculos que faltan."
    : "Verifiqué ambas cuentas, la referencia y los importes. La transferencia ya ocurrió y falta registrarla.";
  const reversion = recuperado
    ? "Verifiqué qué vínculos se retirarán y que se conservarán los apuntes del traspaso."
    : "Verifiqué el efecto en ambos saldos y quiero revertir el registro completo con sus dos vínculos.";
  return (
    <div className="flex items-start gap-2">
      <Checkbox id={id} checked={marcado} onCheckedChange={v => marcar(v === true)} />
      <Label htmlFor={id} className="font-normal leading-snug">
        {revertir ? reversion : registro}
      </Label>
    </div>
  );
}

function DecisionPropuesta({ propuesta, decidir }: Pick<Acciones, "decidir"> & { propuesta: PropuestaFx }) {
  const [autorizada, autorizar] = useState(false);
  const [rechazo, rechazar] = useState(false);
  return (
    <>
      <p className="whitespace-pre-wrap"><strong>Motivo</strong> · {propuesta.resumen.motivo}</p>
      <p>Propuesta de IA · vence {formatFechaHoraTexto(propuesta.vence)}</p>
      {rechazo ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="destructive" onClick={() => decidir({ accion: "rechazar", propuesta })}>Confirmar rechazo</Button>
          <Button type="button" variant="outline" onClick={() => rechazar(false)}>Volver a revisar</Button>
        </div>
      ) : (
        <>
          <Confirmacion recuperado={propuesta.resumen.recuperado} marcado={autorizada} marcar={autorizar} />
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={!autorizada} onClick={() => decidir({ accion: "aprobar", propuesta })}>Autorizar traspaso histórico</Button>
            <Button type="button" variant="outline" onClick={() => { autorizar(false); rechazar(true); }}>Rechazar propuesta</Button>
          </div>
        </>
      )}
    </>
  );
}

// El aviso genérico de 0266 se concreta en cada cuenta. Conserva cualquier otro aviso del servidor.
const avisoSaldo = "El saldo del auxiliar quedará negativo. El banco ya ejecutó la operación. Revisa los ingresos pendientes.";

export function DecisionTraspasoHistorico({ vista, propuesta, decidir, editar, volver }: Acciones & {
  vista: VistaFx; propuesta?: PropuestaFx;
}) {
  const [clave] = useState(() => crypto.randomUUID());
  const negativo = vista.origen.proyectado < 0 || vista.destino.proyectado < 0;
  return (
    <>
      <ResumenTraspasoHistorico par={vista} efecto={vista.recuperado ? "Tras vincular" : "Tras registrar"} />
      {vista.recuperado
        ? <p>Se conservará el traspaso {vista.folio} y se vincularán los apuntes que falten.</p>
        : <p>El banco ya hizo el traspaso. Este registro vincula ambos movimientos sin enviar dinero.</p>}
      {vista.aviso && !(negativo && vista.aviso === avisoSaldo) && <p role="status" className="text-warning">{vista.aviso}</p>}
      {propuesta ? <DecisionPropuesta propuesta={propuesta} decidir={decidir} /> : (
        <Motivo recuperado={vista.recuperado} editar={editar} cancelar={volver} autorizar={motivo => decidir({ accion: "registrar", vista, clave, motivo })} />
      )}
    </>
  );
}

export function RegistroTraspasoHistorico({ detalle, decidir, editar, volver, cerrado, children, volverAMovimientos }: Acciones & {
  detalle: DetalleFx; cerrado?: boolean; children: ReactNode; volverAMovimientos?: () => void;
}) {
  const [revirtiendo, revisar] = useState(false);
  const vigente = detalle.estado === "registrado";
  return (
    <>
      <p role="status" className="font-semibold">{detalle.folio} · {detalle.recuperado
        ? vigente ? "Vínculos del traspaso completados" : "Vínculos de esta operación revertidos"
        : vigente ? "Traspaso registrado" : "Traspaso revertido"}</p>
      <ResumenTraspasoHistorico par={detalle} efecto={revirtiendo ? "Tras revertir" : undefined} />
      {detalle.aviso && <p role="status" className="text-warning">{detalle.aviso}</p>}
      {revirtiendo && vigente && !cerrado && !detalle.aviso ? (
        <>
          <p>{detalle.recuperado
            ? "Se retirarán los vínculos agregados en esta conciliación. El traspaso, sus apuntes y los vínculos anteriores se conservan."
            : "Se retirarán los dos apuntes del auxiliar y se liberarán ambos vínculos. Los estados de cuenta se conservan. La transferencia bancaria seguirá vigente."}</p>
          <Motivo revertir recuperado={detalle.recuperado} editar={editar} cancelar={() => { revisar(false); volver(); }}
            autorizar={motivo => decidir({ accion: "revertir", detalle, motivo })} />
        </>
      ) : (
        <>
          {volverAMovimientos && <Button type="button" onClick={volverAMovimientos}>Volver a movimientos</Button>}
          <details className="space-y-2 border-t">
            <summary className="cursor-pointer py-2 font-medium">Ver soporte e historial</summary>
            {children}
            {vigente && !cerrado && !detalle.aviso && (
              <Button type="button" variant="outline" onClick={() => revisar(true)}>Revisar reversión</Button>
            )}
          </details>
        </>
      )}
    </>
  );
}
