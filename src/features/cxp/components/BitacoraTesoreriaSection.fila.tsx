import { useAutorEvento } from "@/hooks/shared/useAutorEvento";
/**
 * Fila de la bitácora de tesorería (presentación pura).
 */
import { Banknote, Pencil, Trash2, AlertTriangle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatCurrency, formatDateTimeShort } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { resumenCorreccionPago, usuarioEventoPago } from "../services/bitacoraTesoreriaCorreccion";
import { TIPO_MOVIMIENTO_LABELS, type TipoMovimientoBitacora } from "../services/bitacoraTesoreriaFiltros";

type Detalles = Record<string, unknown>;

function num(d: Detalles, k: string): number | null {
  const v = d[k];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function str(d: Detalles, k: string): string | null {
  const v = d[k];
  return typeof v === "string" && v !== "" ? v : null;
}

function EtiquetaMovimiento({ estado }: { estado: string | null }) {
  if (estado === "creado") {
    return <Badge variant="outline" className="text-success border-success/40">Movimiento creado</Badge>;
  }
  if (estado === "dado_de_baja") {
    return <Badge variant="outline" className="text-muted-foreground">Movimiento dado de baja</Badge>;
  }
  if (estado === "no_creado") {
    return (
      <Badge variant="outline" className="text-destructive border-destructive/40">
        <AlertTriangle className="h-3 w-3 mr-1" aria-hidden /> Movimiento no generado
      </Badge>
    );
  }
  if (estado === "sin_cuenta") {
    return <Badge variant="outline" className="text-warning border-warning/40">Sin cuenta bancaria</Badge>;
  }
  return null;
}

interface FilaProps {
  accion: string;
  createdAt: string;
  usuarioEmail: string;
  usuarioId?: string | null;
  detalles: Detalles;
  monedaFactura: string;
  nombreCuenta: Map<string, string>;
}

export function BitacoraTesoreriaFila({
  accion, createdAt, usuarioEmail, usuarioId, detalles, monedaFactura, nombreCuenta,
}: FilaProps) {
  if (accion === "corregir_pago_proveedor") {
    return <FilaCorreccion {...{ createdAt, usuarioEmail, usuarioId, detalles, nombreCuenta }} />;
  }
  const esBaja = accion === "eliminar_pago";
  const esEdicion = accion === "editar_pago";
  const monto = num(detalles, "monto");
  const moneda = str(detalles, "moneda") ?? monedaFactura;
  const cargoMxn = num(detalles, "cargo_mxn");
  const cuentaId = str(detalles, "cuenta_bancaria_id");
  const Icon = esBaja ? Trash2 : esEdicion ? Pencil : Banknote;

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2.5">
      <Icon
        className={cn(
          "h-4 w-4 shrink-0",
          esBaja ? "text-destructive" : esEdicion ? "text-primary" : "text-success",
        )}
        aria-hidden
      />
      <span className="text-body font-medium">
        {TIPO_MOVIMIENTO_LABELS[accion as TipoMovimientoBitacora] ?? accion}
      </span>
      {monto !== null && (
        <span className="text-body tabular-nums">{formatCurrency(monto, moneda)}</span>
      )}
      {cargoMxn !== null && moneda !== "MXN" && (
        <span className="text-body-sm text-muted-foreground tabular-nums">
          Equivalente {formatCurrency(cargoMxn, "MXN")}
        </span>
      )}
      {cuentaId && (
        <span className="text-body-sm text-muted-foreground">
          {accion === "pagar" && "Cuenta al registrar · "}
          {nombreCuenta.get(cuentaId) ?? "Cuenta bancaria"}
        </span>
      )}
      <EtiquetaMovimiento estado={str(detalles, "movimiento_tesoreria")} />
      <span className="ml-auto text-body-sm text-muted-foreground">
        {formatDateTimeShort(createdAt)} · {<Autor email={usuarioEmail} id={usuarioId} />}
      </span>
    </li>
  );
}

function Autor({ email, id }: { email: string; id?: string | null }) {
  const nombre = useAutorEvento(id);
  return <span className="[overflow-wrap:anywhere]">{nombre ?? usuarioEventoPago(email, id)}</span>;
}

function FilaCorreccion({ createdAt, usuarioEmail, usuarioId, detalles, nombreCuenta }: Omit<
  FilaProps, "accion" | "monedaFactura"
>) {
  const correccion = resumenCorreccionPago(detalles, nombreCuenta);
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2.5">
      <Pencil className="h-4 w-4 shrink-0 text-primary" aria-hidden />
      <span className="text-body font-medium">Pago corregido</span>
      {correccion.cuenta && <span className="text-body-sm">{correccion.cuenta}</span>}
      {correccion.fecha && <span className="text-body-sm">Fecha del cargo · {correccion.fecha}</span>}
      <span className="ml-auto text-body-sm text-muted-foreground">
        {formatDateTimeShort(createdAt)} · {<Autor email={usuarioEmail} id={usuarioId} />}
      </span>
      {correccion.motivo && <p className="w-full break-words text-body-sm text-muted-foreground">
        Motivo · {correccion.motivo}
      </p>}
    </li>
  );
}
