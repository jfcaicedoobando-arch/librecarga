/**
 * Barra de filtros y ordenamiento de la bitácora de tesorería.
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  FILTROS_BITACORA_TESORERIA_INICIALES,
  ORDEN_BITACORA_LABELS,
  TIPO_MOVIMIENTO_LABELS,
  hayFiltrosBitacoraActivos,
  type FiltrosBitacoraTesoreria,
  type OrdenBitacora,
  type TipoMovimientoBitacora,
} from "@/features/cxp/services/bitacoraTesoreriaFiltros";

interface Props {
  filtros: FiltrosBitacoraTesoreria;
  onChange: (filtros: FiltrosBitacoraTesoreria) => void;
  usuarios: string[];
}

export function BitacoraTesoreriaToolbar({ filtros, onChange, usuarios }: Props) {
  const [desdeInvalida, setDesdeInvalida] = useState(false);
  const [hastaInvalida, setHastaInvalida] = useState(false);
  const set = <K extends keyof FiltrosBitacoraTesoreria>(
    key: K,
    valor: FiltrosBitacoraTesoreria[K],
  ) => onChange({ ...filtros, [key]: valor });

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 items-end gap-3 rounded-md border bg-muted/30 p-3">
      <div className="space-y-1">
        <Label htmlFor="bitacora-tes-desde">Fecha del evento desde</Label>
        <DatePickerMx
          id="bitacora-tes-desde"
          value={filtros.desde}
          onChange={(iso) => set("desde", iso)}
          onInvalidChange={setDesdeInvalida}
          max={filtros.hasta || undefined}
          calendarMax={filtros.hasta || undefined}
        />
      </div>

      <div className="space-y-1">
        <Label htmlFor="bitacora-tes-hasta">Fecha del evento hasta</Label>
        <DatePickerMx
          id="bitacora-tes-hasta"
          value={filtros.hasta}
          onChange={(iso) => set("hasta", iso)}
          onInvalidChange={setHastaInvalida}
          min={filtros.desde || undefined}
          calendarMin={filtros.desde || undefined}
        />
      </div>

      <div className="space-y-1">
        <Label htmlFor="bitacora-tes-tipo">Tipo de movimiento</Label>
        <Select
          value={filtros.tipo}
          onValueChange={(v) => set("tipo", v as TipoMovimientoBitacora)}
        >
          <SelectTrigger id="bitacora-tes-tipo">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(TIPO_MOVIMIENTO_LABELS).map(([valor, label]) => (
              <SelectItem key={valor} value={valor}>{label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1">
        <Label htmlFor="bitacora-tes-usuario">Usuario / operador</Label>
        <Select value={filtros.usuario} onValueChange={(v) => set("usuario", v)}>
          <SelectTrigger id="bitacora-tes-usuario">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos los usuarios</SelectItem>
            {usuarios.map((u) => (
              <SelectItem key={u} value={u}>{u}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1">
        <Label htmlFor="bitacora-tes-orden">Ordenar por fecha</Label>
        <Select
          value={filtros.orden}
          onValueChange={(v) => set("orden", v as OrdenBitacora)}
        >
          <SelectTrigger id="bitacora-tes-orden">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(ORDEN_BITACORA_LABELS).map(([valor, label]) => (
              <SelectItem key={valor} value={valor}>{label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {(desdeInvalida || hastaInvalida) && (
        <p role="status" className="col-span-full text-body-sm text-destructive">
          Revisa el formato o rango de fechas antes de consultar los resultados.
        </p>
      )}

      {hayFiltrosBitacoraActivos(filtros) && (
        <div className="col-span-full">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setDesdeInvalida(false);
              setHastaInvalida(false);
              onChange({ ...FILTROS_BITACORA_TESORERIA_INICIALES, orden: filtros.orden });
            }}
          >
            Limpiar filtros
          </Button>
        </div>
      )}
    </div>
  );
}
