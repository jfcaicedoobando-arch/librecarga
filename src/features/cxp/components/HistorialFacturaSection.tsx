/**
 * Sección plegable con el historial unificado de una factura de proveedor:
 * captura, aprobación/rechazo, pagos, notas de crédito y eliminación.
 */
import {
  FilePlus2,
  Check,
  X,
  Banknote,
  FileMinus2,
  Trash2,
  Circle,
  AlertTriangle,
  Loader2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ListSkeleton } from "@/components/shared/states/ListSkeleton";
import { DocumentoRailCard } from "@/components/shared/documento/DocumentoRailCard";
import { cn } from "@/lib/utils";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";

import { formatCurrency } from "@/lib/formatters";
import { humanizarEnum } from "@/lib/ui/enumLabels";
import { FechaEventoFactura } from "./FechaEventoFactura";
import { DatosDeclaradosBitacora } from "./HistorialDatosBitacora";
import { getErrorMessage } from "@/lib/errors";
import {
  useHistorialFactura,
  type EventoHistorialFactura,
} from "@/features/cxp/hooks/useHistorialFactura";

const ACCIONES_HISTORIAL_CXP: Record<string, string> = {
  insertar_conceptos_cfdi: "Conceptos CFDI insertados",
  vincular_embarque_sugerido: "Embarque sugerido vinculado",
  pagar: "Pago registrado en bitácora",
};

const PREFIJO_ACTIVIDAD = "Actividad registrada: ";
const SNAKE_CASE_REGEX = /^[a-z0-9]+(_[a-z0-9]+)+$/;

function humanizarDescripcionHistorial(descripcion: string): string {
  const sinPrefijo = descripcion.startsWith(PREFIJO_ACTIVIDAD)
    ? descripcion.slice(PREFIJO_ACTIVIDAD.length).trim()
    : descripcion.trim();
  if (ACCIONES_HISTORIAL_CXP[sinPrefijo]) return ACCIONES_HISTORIAL_CXP[sinPrefijo];
  if (SNAKE_CASE_REGEX.test(sinPrefijo)) return humanizarEnum(sinPrefijo);
  return descripcion;
}

function filtrarEventosHistorial(eventos: EventoHistorialFactura[]): EventoHistorialFactura[] {
  const tienePagoReal = eventos.some((ev) => ev.tipo === "pago");
  if (!tienePagoReal) return eventos;
  return eventos.filter((ev) => {
    if (ev.tipo !== "actividad") return true;
    return ev.detalles?.accion_registrada !== "pagar" && ev.descripcion !== `${PREFIJO_ACTIVIDAD}pagar`;
  });
}

interface Props {
  facturaId: string;
  compacto?: boolean;
}

function iconoTipo(tipo: string) {
  switch (tipo) {
    case "creada":
      return { Icon: FilePlus2, color: "text-primary", ring: "ring-primary/30" };
    case "aprobada":
      return { Icon: Check, color: "text-success", ring: "ring-success/30" };
    case "rechazada":
      return { Icon: X, color: "text-destructive", ring: "ring-destructive/30" };
    case "pago":
      return { Icon: Banknote, color: "text-success", ring: "ring-success/30" };
    case "nota_credito":
      return { Icon: FileMinus2, color: "text-warning", ring: "ring-warning/30" };
    case "eliminada":
      return { Icon: Trash2, color: "text-destructive", ring: "ring-destructive/30" };
    default:
      return { Icon: Circle, color: "text-muted-foreground", ring: "ring-border" };
  }
}

function FilaEvento({ ev }: { ev: EventoHistorialFactura }) {
  const tipoVisible = ev.tipo === "pago" && ev.detalles?.es_ajuste === true ? "ajuste" : ev.tipo;
  const { Icon, color, ring } = iconoTipo(tipoVisible);
  const motivo =
    ev.tipo === "rechazada" && typeof ev.detalles?.motivo_rechazo === "string" && ev.detalles.motivo_rechazo.trim()
      ? ev.detalles.motivo_rechazo
      : null;
  return (
    <li className="relative pl-8">
      <span
        className={cn(
          "absolute left-0 top-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-background ring-2",
          ring,
        )}
      >
        <Icon className={cn("h-3.5 w-3.5", color)} />
      </span>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-body font-medium">{humanizarDescripcionHistorial(ev.descripcion)}</span>
        {ev.monto != null && ev.moneda && (
          <span className="text-body tabular-nums font-semibold">
            {formatCurrency(Number(ev.monto), ev.moneda)}
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-body-sm text-muted-foreground mt-0.5">
        <FechaEventoFactura ev={ev} />
        {ev.actor_email && (
          <>
            <span>·</span>
            <Badge variant="outline" className="max-w-full whitespace-normal py-0 px-1.5 text-label font-normal [overflow-wrap:anywhere]">
              {ev.actor_email}
            </Badge>
          </>
        )}
      </div>
      {motivo && (
        <p className="text-body-sm italic text-muted-foreground mt-1">
          Motivo: {motivo}
        </p>
      )}
      {ev.detalles?.snapshot_historico_disponible === false && (
        <p className="text-body-sm text-muted-foreground mt-1">
          Importe o moneda de este evento no disponibles.
        </p>
      )}
      {ev.detalles?.procedencia_verificada === false && (
        <p className="text-body-sm text-muted-foreground mt-1">
          Datos de bitácora; procedencia no verificable.
        </p>
      )}
      <DatosDeclaradosBitacora tipo={ev.tipo} detalles={ev.detalles} />
    </li>
  );
}

export function HistorialFacturaSection({ facturaId, compacto = false }: Props) {
  const {
    data: eventos = [],
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useHistorialFactura(facturaId, true);
  const eventosVisibles = filtrarEventosHistorial(eventos);
  const faltantes = eventosVisibles.filter(e => e.detalles?.snapshot_historico_disponible === false).length;
  const sinVerificar = eventosVisibles.filter(e => e.detalles?.procedencia_verificada === false).length;
  const lista = <ol className="relative ml-3 space-y-4 border-l-2 border-border pl-1">
    {eventosVisibles.map((ev, i) => <FilaEvento key={`${ev.tipo}-${ev.ts}-${i}`} ev={ev} />)}
  </ol>;

  return (
    <DocumentoRailCard count={eventosVisibles.length}>
      {isLoading ? (
        <ListSkeleton rows={3} />
      ) : isError ? (
        <div className="flex flex-col items-center gap-2 py-4 text-center">
          <AlertTriangle className="h-5 w-5 text-destructive" />
          <p className="text-body font-medium text-destructive">
            No se pudo cargar el historial.
          </p>
          {error instanceof Error && (
            <p className="max-w-md truncate text-body-sm text-muted-foreground">
              {getErrorMessage(error)}
            </p>
          )}
          <Button size="sm" variant="outline" onClick={() => refetch()}>
            Reintentar
          </Button>
        </div>
      ) : eventosVisibles.length === 0 ? (
        <EmptyStateInline icon={Circle} message="Sin eventos registrados aún." className="py-4" />
      ) : (
        <>
          {isFetching && (
            <div className="mb-2 flex items-center gap-1.5 text-label italic text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Actualizando…</span>
            </div>
          )}
          {compacto ? <details>
            <summary className="cursor-pointer py-2 text-body-sm font-medium">
              Ver historial completo
              {faltantes > 0 && <span className="block text-muted-foreground">Sin importe o moneda · {faltantes}</span>}
              {sinVerificar > 0 && <span className="block text-muted-foreground">Procedencia sin verificar · {sinVerificar}</span>}
            </summary>
            {lista}
          </details> : lista}
        </>
      )}
    </DocumentoRailCard>
  );
}
