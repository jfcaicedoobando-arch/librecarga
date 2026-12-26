/**
 * Campos de filtros para el listado de Proformas.
 * Componente puramente presentacional, mismo patrón que `EmbarquesFiltrosCampos`:
 *   - `inline`             → barra desktop: search + Estado + Cliente
 *   - `stacked-all`        → sheet mobile: todos con labels
 *   - `stacked-secondary`  → sheet desktop: Operador + rango de fecha de emisión
 */
import { useId } from "react";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import SearchInput from "@/components/shared/SearchInput";
import { Hint } from "@/components/shared/Hint";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { hoyMx } from "@/lib/date/mx";
import {
  ESTADOS_UNIFICADOS,
  LABEL_ESTADO_UNIFICADO,
} from "@/lib/domain/estadoUnificado";
import { rangoLabel } from "@/lib/ui/rangoFechasCopy";

interface ClienteOption { id: string; nombre: string }

export interface ProformasFiltrosCamposProps {
  search: string;
  onSearchChange: (v: string) => void;
  filtroEstado: string;
  onFiltroEstadoChange: (v: string) => void;
  filtroCliente: string;
  onFiltroClienteChange: (v: string) => void;
  filtroOperador: string;
  onFiltroOperadorChange: (v: string) => void;
  fechaDesde: string;
  onFechaDesdeChange: (v: string) => void;
  fechaHasta: string;
  onFechaHastaChange: (v: string) => void;
  onFechaDesdeInvalidChange?: (invalid: boolean) => void;
  onFechaHastaInvalidChange?: (invalid: boolean) => void;
  clientes: ClienteOption[];
  operadores: string[];
  layout: "inline" | "stacked-all" | "stacked-secondary";
}

export function ProformasFiltrosCampos(props: ProformasFiltrosCamposProps) {
  const estadoId = useId();
  const clienteId = useId();
  const operadorId = useId();
  const desdeId = useId();
  const hastaId = useId();
  const hoy = hoyMx();
  const EstadoSelect = (
    <Select value={props.filtroEstado} onValueChange={props.onFiltroEstadoChange}>
      <Hint label="Filtrar por estado">
        <SelectTrigger id={estadoId} className="w-full md:w-[180px]" aria-label="Estado de la proforma">
          <SelectValue placeholder="Estado" className="truncate" />
        </SelectTrigger>
      </Hint>
      <SelectContent>
        <SelectItem value="todas">Todos los estados</SelectItem>
        {ESTADOS_UNIFICADOS.map((e) => (
          <SelectItem key={e} value={e}>{LABEL_ESTADO_UNIFICADO[e]}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  const ClienteSelect = (
    <Select value={props.filtroCliente} onValueChange={props.onFiltroClienteChange}>
      <Hint label="Filtrar por cliente">
        <SelectTrigger id={clienteId} className="w-full md:w-[210px]" aria-label="Cliente">
          <SelectValue placeholder="Cliente" className="truncate" />
        </SelectTrigger>
      </Hint>
      <SelectContent>
        <SelectItem value="todos">Todos los clientes</SelectItem>
        {props.clientes.map((c) => (
          <SelectItem key={c.id} value={c.id}>
            {c.nombre}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  const OperadorSelect = (
    <Select value={props.filtroOperador} onValueChange={props.onFiltroOperadorChange}>
      <Hint label="Filtrar por operador">
        <SelectTrigger id={operadorId} className="w-full" aria-label="Operador">
          <SelectValue placeholder="Operador" className="truncate" />
        </SelectTrigger>
      </Hint>
      <SelectContent>
        <SelectItem value="todos">Todos los operadores</SelectItem>
        {props.operadores.map((op) => <SelectItem key={op} value={op}>{op}</SelectItem>)}
      </SelectContent>
    </Select>
  );

  const FechaDesde = (
    <DatePickerMx
      id={desdeId}
      value={props.fechaDesde}
      onChange={props.onFechaDesdeChange}
      onInvalidChange={props.onFechaDesdeInvalidChange}
      calendarMax={props.fechaHasta || hoy}
      className="w-full"
      title={rangoLabel("Emisión", "desde")}
    />
  );

  const FechaHasta = (
    <DatePickerMx
      id={hastaId}
      value={props.fechaHasta}
      onChange={props.onFechaHastaChange}
      onInvalidChange={props.onFechaHastaInvalidChange}
      calendarMin={props.fechaDesde || undefined}
      calendarMax={hoy}
      className="w-full"
      title={rangoLabel("Emisión", "hasta")}
    />
  );

  if (props.layout === "inline") {
    return (
      <>
        <SearchInput
          value={props.search}
          onChange={props.onSearchChange}
          placeholder="Buscar por número, expediente, cliente o folio…"
          className="flex-1 min-w-[200px]"
        />
        {EstadoSelect}
        {ClienteSelect}
      </>
    );
  }

  if (props.layout === "stacked-secondary") {
    return (
      <div className="space-y-4">
        <FieldGroup htmlFor={operadorId} label="Operador">{OperadorSelect}</FieldGroup>
        <FieldGroup htmlFor={desdeId} label={rangoLabel("Emisión", "desde")}>{FechaDesde}</FieldGroup>
        <FieldGroup htmlFor={hastaId} label={rangoLabel("Emisión", "hasta")}>{FechaHasta}</FieldGroup>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <FieldGroup htmlFor={estadoId} label="Estado">{EstadoSelect}</FieldGroup>
      <FieldGroup htmlFor={clienteId} label="Cliente">{ClienteSelect}</FieldGroup>
      <FieldGroup htmlFor={operadorId} label="Operador">{OperadorSelect}</FieldGroup>
      <FieldGroup htmlFor={desdeId} label={rangoLabel("Emisión", "desde")}>{FechaDesde}</FieldGroup>
      <FieldGroup htmlFor={hastaId} label={rangoLabel("Emisión", "hasta")}>{FechaHasta}</FieldGroup>
    </div>
  );
}

function FieldGroup({ label, htmlFor, children }: { label: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor} className="text-body-sm font-medium text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}
