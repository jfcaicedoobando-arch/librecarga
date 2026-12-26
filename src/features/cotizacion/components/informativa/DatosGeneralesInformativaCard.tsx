import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export interface ErroresGeneralesInformativa {
  cliente?: string;
  desde?: string;
  hasta?: string;
}

interface Props {
  formId: string;
  clientes: Array<{ id: string; nombre: string }>;
  loadingClientes: boolean;
  errorClientes: boolean;
  onRefetchClientes?: () => unknown;
  clienteId: string;
  onClienteChange: (v: string) => void;
  vigenciaDesde: string;
  onVigenciaDesdeChange: (v: string) => void;
  vigenciaHasta: string;
  onVigenciaHastaChange: (v: string) => void;
  onDesdeInvalidChange?: (invalid: boolean) => void;
  onHastaInvalidChange?: (invalid: boolean) => void;
  errores: ErroresGeneralesInformativa;
}

export function DatosGeneralesInformativaCard({
  formId,
  clientes,
  loadingClientes,
  errorClientes,
  onRefetchClientes,
  clienteId,
  onClienteChange,
  vigenciaDesde,
  onVigenciaDesdeChange,
  vigenciaHasta,
  onVigenciaHastaChange,
  onDesdeInvalidChange,
  onHastaInvalidChange,
  errores,
}: Props) {
  return (
    <Card>
      <CardHeader><CardTitle>Datos generales</CardTitle></CardHeader>
      <CardContent className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="md:col-span-3">
          <Label htmlFor={`${formId}-cliente`}>Cliente *</Label>
          <Select value={clienteId || undefined} onValueChange={onClienteChange} disabled={loadingClientes}>
            <SelectTrigger
              id={`${formId}-cliente`}
              aria-required="true"
              aria-invalid={!!errores.cliente || undefined}
              aria-describedby={errores.cliente ? `${formId}-cliente-error` : undefined}
            >
              <SelectValue placeholder={loadingClientes ? "Cargando clientes…" : "Seleccionar cliente…"} />
            </SelectTrigger>
            <SelectContent>
              {clientes.map((c) => <SelectItem key={c.id} value={c.id}>{c.nombre}</SelectItem>)}
            </SelectContent>
          </Select>
          {errorClientes && (
            <p role="alert" className="mt-1 text-body-sm text-destructive flex items-center gap-2">
              <span>No se pudieron cargar los clientes.</span>
              {onRefetchClientes && (
                <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => void onRefetchClientes()}>
                  Reintentar
                </Button>
              )}
            </p>
          )}
          {errores.cliente && (
            <p id={`${formId}-cliente-error`} role="alert" className="mt-1 text-body-sm text-destructive">
              {errores.cliente}
            </p>
          )}
        </div>
        <div>
          <Label htmlFor={`${formId}-desde`}>Vigencia desde *</Label>
          <DatePickerMx
            id={`${formId}-desde`}
            value={vigenciaDesde}
            max={vigenciaHasta || undefined}
            calendarMax={vigenciaHasta || undefined}
            onChange={onVigenciaDesdeChange}
            onInvalidChange={onDesdeInvalidChange}
            errorText={errores.desde}
            aria-required
            className="w-full"
          />
        </div>
        <div>
          <Label htmlFor={`${formId}-hasta`}>Vigencia hasta *</Label>
          <DatePickerMx
            id={`${formId}-hasta`}
            value={vigenciaHasta}
            min={vigenciaDesde || undefined}
            calendarMin={vigenciaDesde || undefined}
            onChange={onVigenciaHastaChange}
            onInvalidChange={onHastaInvalidChange}
            errorText={errores.hasta}
            aria-required
            className="w-full"
          />
        </div>
      </CardContent>
    </Card>
  );
}
