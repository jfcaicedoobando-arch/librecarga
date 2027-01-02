import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { notifySuccess } from "@/lib/ui/appFeedback";
import { cargosDevolucion, naturalezaApunte, type PedidoApuntes, type VistaApuntes } from "../domain/apuntesExtracto";
import type { Bandeja, Linea } from "../domain/evidencia";
import { tesoreria } from "../queryKeys";
import { conciliarApuntes, ErrorBanco, previsualizarApuntes } from "../services/evidencia";
import { puedeRevisarTraspaso } from "../services/traspasoHistorico";
import { ResumenApuntesExtracto } from "./ResumenApuntesExtracto";

interface Props {
  cuenta: string;
  linea: Linea;
  datos: Bandeja;
  naturaleza: string;
  motivo: string;
}

export function ConciliarApuntesExtracto({ cuenta, linea, datos, naturaleza, motivo }: Props) {
  const { role } = captureAuthDataScope();
  const tipo = naturalezaApunte.safeParse(naturaleza);
  if (!puedeRevisarTraspaso(role) || !tipo.success || !linea.statementId || !linea.version) return null;
  const pedido: PedidoApuntes = { linea: linea.id, statementId: linea.statementId, version: linea.version, motivo: motivo.trim(),
    naturaleza: tipo.data };
  const cargos = tipo.data === "Reintegro" ? cargosDevolucion(linea, datos.filas) : [];
  return <DecisionApuntes key={JSON.stringify(pedido)} cuenta={cuenta} pedido={pedido} cargos={cargos} />;
}

function DecisionApuntes({ cuenta, pedido, cargos }: {
  cuenta: string; pedido: PedidoApuntes; cargos: Linea[];
}) {
  const sesion = captureAuthDataScope();
  const cache = useQueryClient();
  const [cargo, elegir] = useState("");
  const [revisado, revisar] = useState(false);
  const opcion = cargos.find(p => p.id === cargo);
  const seleccion = { ...pedido, ...(opcion && { contraparte: opcion.id }) };
  const consultar = useMutation({ mutationFn: previsualizarApuntes.bind(null, cuenta) });
  const decidir = useMutation({
    mutationFn: (vista: VistaApuntes) => conciliarApuntes(vista, seleccion),
    onSuccess: async () => {
      if (!sesion.isCurrent()) return;
      notifySuccess(undefined, { title: "Apuntes vinculados al extracto." });
      await cache.invalidateQueries({ queryKey: tesoreria.all });
    },
  });
  const vista = consultar.data;
  const tema = decidir.error ?? consultar.error;
  const ocupado = consultar.isPending || decidir.isPending;
  const actualizar = () => {
    decidir.reset();
    revisar(false);
    consultar.mutate(seleccion);
  };
  return (
    <fieldset className="lc-section min-w-0 space-y-3" disabled={ocupado} aria-busy={ocupado}>
      <legend className="font-medium">Conciliar apunte desde el extracto</legend>
      {!vista && <ElegirCargo cargos={cargos} cargo={cargo} elegir={elegir} />}
      {pedido.motivo.length < 10 && <p>Captura una justificación de al menos 10 caracteres en Clasificación y soporte.</p>}
      {tema && <p role="alert">{tema instanceof ErrorBanco ? tema.message : "Actualiza el extracto y comprueba el resultado antes de reintentar."}</p>}
      {!vista || decidir.isError ? (
        <Button type="button" variant="outline" disabled={pedido.motivo.length < 10 || pedido.motivo.length > 400} onClick={actualizar}>
          {decidir.isError ? "Comprobar estado de la conciliación" : "Revisar apunte y vínculo"}
        </Button>
      ) : (
        <>
          <ResumenApuntesExtracto vista={vista} />
          {vista.estado === "completo" || decidir.isSuccess
            ? <p role="status">Vinculado al extracto · pendiente cero</p> :
            <Decidir revisor={revisado} revisar={revisar} confirmar={() => decidir.mutate(vista, {
              onError: () => revisar(false),
            })} cancelar={() => { consultar.reset(); revisar(false); }} />}
        </>
      )}
    </fieldset>
  );
}

function ElegirCargo({ cargos, cargo, elegir }: { cargos: Linea[]; cargo: string; elegir: (id: string) => void }) {
  const id = useId();
  if (!cargos.length) return null;
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>Cargo original de esta devolución</Label>
      <Select value={cargo || "ninguno"} onValueChange={elegir}>
        <SelectTrigger id={id}><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="ninguno">Sólo conciliar el reintegro</SelectItem>
          {cargos.map(p => <SelectItem key={p.id} value={p.id}>{p.fecha} · {p.referencia} · {p.concepto}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}

function Decidir({ revisor, revisar, confirmar, cancelar }: {
  revisor: boolean; revisar: (v: boolean) => void; confirmar: () => void; cancelar: () => void;
}) {
  const id = useId();
  return (
    <>
      <div className="flex items-center gap-2">
        <Checkbox id={id} checked={revisor} onCheckedChange={v => revisar(v === true)} />
        <Label htmlFor={id}>Verifiqué las referencias, los importes y los saldos.</Label>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={!revisor} onClick={confirmar}>Confirmar apunte y vínculo</Button>
        <Button type="button" variant="outline" onClick={cancelar}>Volver a revisar</Button>
      </div>
    </>
  );
}
