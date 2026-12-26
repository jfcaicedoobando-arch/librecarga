import { useState } from "react";
import { clavesPropias } from "@/lib/domain/clavesPropias";
/**
 * Sub-componentes de `HallazgosFiltros` extraídos para mantener el archivo
 * principal ≤200 LOC (Power of 10).
 */
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { formatDateOnlyLocal, parseDateOnlyLocal } from "@/lib/date/dateOnly";
import type { ReglaAuditoria, SeveridadAuditoria } from "@/features/auditoria/types";
import type { FiltroRevision, FiltroResponsable } from "@/features/auditoria/hooks";
import { reglaLabel } from "./hallazgosTablaConfig";
import {
  filtroResponsableSchema, filtroRevisionSchema,
  reglaAuditoriaFiltroSchema, severidadFiltroSchema,
} from "./hallazgosFiltrosSchemas";

interface SelectsProps {
  filtroRegla: ReglaAuditoria | "todas";
  filtroSev: SeveridadAuditoria | "todas";
  filtroCliente: string;
  filtroRevision: FiltroRevision;
  filtroResponsable: FiltroResponsable;
  clientes: string[];
  setFiltroRegla: (v: ReglaAuditoria | "todas") => void;
  setFiltroSev: (v: SeveridadAuditoria | "todas") => void;
  setFiltroCliente: (v: string) => void;
  setFiltroRevision: (v: FiltroRevision) => void;
  setFiltroResponsable: (v: FiltroResponsable) => void;
}

export function HallazgosFiltrosSelects(p: SelectsProps) {
  return (
    <>
      <Select value={p.filtroRegla} onValueChange={(v) => p.setFiltroRegla(reglaAuditoriaFiltroSchema.parse(v))}>
        <SelectTrigger className="w-[200px] text-body-sm" aria-label="Filtrar por regla"><SelectValue placeholder="Regla" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="todas">Todas las reglas</SelectItem>
          {clavesPropias(reglaLabel).map((r) => (
            <SelectItem key={r} value={r}>{reglaLabel[r]}</SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select value={p.filtroSev} onValueChange={(v) => p.setFiltroSev(severidadFiltroSchema.parse(v))}>
        <SelectTrigger className="w-[130px] text-body-sm" aria-label="Filtrar por severidad"><SelectValue placeholder="Severidad" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="todas">Severidad</SelectItem>
          <SelectItem value="critico">Crítico</SelectItem>
          <SelectItem value="alto">Alto</SelectItem>
          <SelectItem value="medio">Medio</SelectItem>
        </SelectContent>
      </Select>

      <Select value={p.filtroCliente} onValueChange={p.setFiltroCliente}>
        <SelectTrigger className="w-[200px] text-body-sm" aria-label="Filtrar por cliente"><SelectValue placeholder="Cliente" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="todos">Todos los clientes</SelectItem>
          {p.clientes.map((c) => (
            <SelectItem key={c} value={c}>{c}</SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select value={p.filtroRevision} onValueChange={(v) => p.setFiltroRevision(filtroRevisionSchema.parse(v))}>
        <SelectTrigger className="w-[175px] text-body-sm" aria-label="Filtrar por revisión"><SelectValue placeholder="Revisión" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="todos">Todas las revisiones</SelectItem>
          <SelectItem value="pendientes">Pendientes</SelectItem>
          <SelectItem value="en_progreso">En progreso</SelectItem>
          <SelectItem value="revisados">Revisados</SelectItem>
        </SelectContent>
      </Select>

      <Select value={p.filtroResponsable} onValueChange={(v) => p.setFiltroResponsable(filtroResponsableSchema.parse(v))}>
        <SelectTrigger className="w-[185px] text-body-sm" aria-label="Filtrar por responsable"><SelectValue placeholder="Responsable" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="todos">Todos los responsables</SelectItem>
          <SelectItem value="mios">Asignados a mí</SelectItem>
          <SelectItem value="sin_asignar">Sin asignar</SelectItem>
          <SelectItem value="vencidos">Vencidos</SelectItem>
        </SelectContent>
      </Select>
    </>
  );
}

interface DateRangeProps {
  etaDesde: Date | undefined;
  etaHasta: Date | undefined;
  setEtaDesde: (d: Date | undefined) => void;
  setEtaHasta: (d: Date | undefined) => void;
}

export function HallazgosFiltrosFechas({ etaDesde, etaHasta, setEtaDesde, setEtaHasta }: DateRangeProps) {
  const [inv, setInv] = useState({ d: false, h: false });
  const desdeIso = etaDesde ? formatDateOnlyLocal(etaDesde) : "";
  const hastaIso = etaHasta ? formatDateOnlyLocal(etaHasta) : "";
  return (
    <>
      <DatePickerMx
        aria-label="ETA desde"
        placeholder="ETA desde"
        value={desdeIso}
        max={hastaIso || undefined}
        onInvalidChange={(d) => setInv((p) => ({ ...p, d }))}
        aria-invalid={inv.d || undefined}
        onChange={(iso) => setEtaDesde(iso ? parseDateOnlyLocal(iso) : undefined)}
        className="w-full sm:w-48 md:w-44"
      />
      <DatePickerMx
        aria-label="ETA hasta"
        placeholder="ETA hasta"
        value={hastaIso}
        min={desdeIso || undefined}
        onInvalidChange={(h) => setInv((p) => ({ ...p, h }))}
        aria-invalid={inv.h || undefined}
        onChange={(iso) => setEtaHasta(iso ? parseDateOnlyLocal(iso) : undefined)}
        className="w-full sm:w-48 md:w-44"
      />
    </>
  );
}
