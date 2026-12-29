import { useState } from "react";
import { SustituirRep } from "./SustituirRep";
import { HistorialRep } from "./HistorialRep";
import { Ban, Replace, Ellipsis, History, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { PagoRow } from "./FacturaPagosTabla";

interface Props {
  pago: PagoRow;
  onSustituir?: (pago: PagoRow) => void;
  onEliminar: (id: string) => void;
  onCancelarRep: (pago: PagoRow) => void;
}

function opcionesRep(pago: PagoRow) {
  const estado = (pago.rep_cancellation_status ?? "").toLowerCase();
  const vigente = !!pago.uuid_rep && !pago.rep_cancelado_en && estado !== "accepted";
  const verificando = vigente && ["pending", "verifying"].includes(estado);
  const consultable = vigente && !verificando && pago.estado_rep === "Timbrado";
  const cancelar = vigente && !verificando && !pago.sustitucion;
  return { vigente, verificando, consultable, cancelar };
}

export function AccionesPagoFactura({ pago, onEliminar, onCancelarRep, onSustituir }: Props) {
  const [sustituir, setSustituir] = useState<{ uuid: string; folio: string } | null>(null);
  const [historial, setHistorial] = useState(false);
  if (pago.sustitucion === "sin_permiso") return null;
  const { vigente, verificando, consultable, cancelar } = opcionesRep(pago);
  const abierta = pago.sustitucion === "abierta";
  const sinVerificar = pago.sustitucion === "sin_verificar";
  function revisar() {
    if (onSustituir) onSustituir(pago);
    else if (pago.uuid_rep) setSustituir({ uuid: pago.uuid_rep, folio: [pago.serie_rep, pago.folio_rep].join("") });
  }
  return <div data-no-row-nav className="ml-auto flex justify-end" onClick={e => e.stopPropagation()}>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Más acciones del pago" className="size-11 md:size-9">
          <Ellipsis aria-hidden className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="top" updatePositionStrategy="always" collisionPadding={12} className="max-w-64">
        {abierta && <DropdownMenuLabel>Sustitución en curso</DropdownMenuLabel>}
        {sinVerificar && <DropdownMenuLabel>Estado de sustitución por verificar</DropdownMenuLabel>}
        {vigente && !pago.sustitucion && <DropdownMenuLabel className="font-normal text-muted-foreground">
          {verificando ? "Cancelación en revisión ante el SAT." : "Cancela el REP antes de eliminar el pago."}
        </DropdownMenuLabel>}
        {consultable && <DropdownMenuItem className="min-h-11" onSelect={() => setHistorial(true)}>
          <History aria-hidden className="size-4" />Historial del REP
        </DropdownMenuItem>}
        {consultable && !sinVerificar && <DropdownMenuItem className="min-h-11" onSelect={revisar}>
          <Replace aria-hidden className="size-4" />{abierta ? "Revisar sustitución" : "Sustituir REP"}
        </DropdownMenuItem>}
        {cancelar && <DropdownMenuItem className="min-h-11 text-destructive" onSelect={() => onCancelarRep(pago)}>
          <Ban aria-hidden className="size-4" />Cancelar REP ante el SAT
        </DropdownMenuItem>}
        <DropdownMenuItem className="min-h-11 text-destructive" disabled={vigente} onSelect={() => {
          if (!vigente) onEliminar(pago.id);
        }}>
          <Trash2 aria-hidden className="size-4" />Eliminar pago
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    {historial && consultable && <HistorialRep key={pago.id + pago.uuid_rep} id={pago.id}
      uuid={pago.uuid_rep!} cerrar={() => setHistorial(false)} />}
    {sustituir && <SustituirRep key={pago.id} id={pago.id} uuid={sustituir.uuid} pago={pago}
      factura={pago.factura_id} folio={sustituir.folio} cerrar={() => setSustituir(null)} />}
  </div>;
}
