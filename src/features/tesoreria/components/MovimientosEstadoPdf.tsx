import { useRef, useState } from "react";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hoyMx } from "@/lib/date/hoyMx";
import { MAX_LINEAS_PDF, MAX_PAGINAS_PDF, type LecturaPdf } from "../domain/estadoPdf";

type Linea = LecturaPdf["lines"][number];
const TAMANO = 20;

function lineaConDatos(linea: Linea) {
  return Boolean(linea.date || linea.settlementDate || linea.reference.trim() || linea.description.trim() || linea.amount);
}

export function MovimientosEstadoPdf({ lineas, cambiar, disabled, onInvalidChange, desde, hasta }: {
  lineas: Linea[];
  cambiar: (lineas: Linea[]) => void;
  disabled?: boolean;
  onInvalidChange?: (invalida: boolean) => void;
  desde?: string | null;
  hasta?: string | null;
}) {
  const [pagina, ir] = useState(0);
  const [porQuitar, setPorQuitar] = useState<{ linea: Linea; index: number } | null>(null);
  const hoy = hoyMx();
  const invalidasRef = useRef<Record<string, boolean>>({});
  const ultima = Math.max(0, Math.ceil(lineas.length / TAMANO) - 1);
  const actual = Math.min(pagina, ultima);
  const inicio = actual * TAMANO;
  const visibles = lineas.slice(inicio, inicio + TAMANO);

  function marcarInvalida(clave: string, valor: boolean) {
    if (valor) invalidasRef.current[clave] = true;
    else delete invalidasRef.current[clave];
    onInvalidChange?.(Object.keys(invalidasRef.current).length > 0);
  }

  function modificar(index: number, cambio: Partial<Linea>) {
    cambiar(lineas.map((l, i) => i === index ? { ...l, ...cambio } : l));
  }

  function agregar() {
    ir(Math.floor(lineas.length / TAMANO));
    cambiar([...lineas, {
      id: crypto.randomUUID(), date: "", reference: "", description: "", amount: 0, page: lineas.at(-1)?.page ?? 1,
    }]);
  }

  function quitar(linea: Linea, index: number) {
    marcarInvalida(`${linea.id}-date`, false);
    marcarInvalida(`${linea.id}-settlement`, false);
    cambiar(lineas.filter((_, i) => i !== index));
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <SectionHeading as="h3" variant="subsection">Movimientos ({lineas.length})</SectionHeading>
        <Button type="button" size="sm" variant="outline" disabled={lineas.length >= MAX_LINEAS_PDF} onClick={agregar}>
          Agregar movimiento
        </Button>
        {ultima > 0 && (
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" variant="ghost" disabled={!actual} onClick={() => ir(actual - 1)}>Anterior</Button>
            <span className="text-body-sm tabular-nums">Filas {inicio + 1} a {inicio + visibles.length}</span>
            <Button type="button" size="sm" variant="ghost" disabled={actual === ultima} onClick={() => ir(actual + 1)}>Siguiente</Button>
          </div>
        )}
      </div>
      <p className="text-body-sm text-muted-foreground">Usa importes positivos para abonos y negativos para cargos.</p>
      {lineas.length === 0 && (
        <EmptyStateInline message="Sin movimientos capturados. Comprueba los conteos y los saldos del resumen." />
      )}
      <div className="space-y-2">
        {visibles.map((linea, offset) => {
          const index = inicio + offset;
          return (
            <Card key={linea.id}>
              <CardContent className="p-3">
                <fieldset className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <legend className="mb-1 text-label font-medium text-muted-foreground">Fila {index + 1}</legend>
                  <div className="space-y-1">
                    <Label htmlFor={`${linea.id}-page`}>Página</Label>
                    <Input id={`${linea.id}-page`} aria-label="Página" type="number" min={1} max={MAX_PAGINAS_PDF}
                      className="tabular-nums" value={linea.page || ""}
                      onChange={(e) => modificar(index, { page: Number(e.target.value) })} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`${linea.id}-date`}>Fecha</Label>
                    <DatePickerMx id={`${linea.id}-date`} value={linea.date} disabled={disabled}
                      max={hoy} calendarMin={desde ?? undefined} calendarMax={hasta ?? hoy}
                      onInvalidChange={(inv) => marcarInvalida(`${linea.id}-date`, inv)}
                      onChange={(v) => modificar(index, { date: v })} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`${linea.id}-settlement`}>Fecha de liquidación</Label>
                    <DatePickerMx id={`${linea.id}-settlement`} value={linea.settlementDate ?? ""} disabled={disabled}
                      max={hoy} calendarMin={linea.date || desde || undefined} calendarMax={hoy}
                      onInvalidChange={(inv) => marcarInvalida(`${linea.id}-settlement`, inv)}
                      onChange={(v) => modificar(index, { settlementDate: v || undefined })} />
                  </div>
                  <div className="space-y-1 sm:col-span-2 lg:col-span-1">
                    <Label htmlFor={`${linea.id}-desc`}>Descripción</Label>
                    <Input id={`${linea.id}-desc`} aria-label="Descripción" type="text" value={linea.description} maxLength={1000}
                      onChange={(e) => modificar(index, { description: e.target.value })} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`${linea.id}-ref`}>Referencia</Label>
                    <Input id={`${linea.id}-ref`} aria-label="Referencia" type="text" className="font-mono" value={linea.reference} maxLength={250}
                      onChange={(e) => modificar(index, { reference: e.target.value })} />
                  </div>
                  <div className="flex items-end gap-2">
                    <div className="min-w-0 grow space-y-1">
                      <Label htmlFor={`${linea.id}-amount`}>Importe</Label>
                      <Input id={`${linea.id}-amount`} aria-label="Importe" type="number" step="0.01"
                        className="tabular-nums" value={linea.amount || ""}
                        onChange={(e) => modificar(index, { amount: Number(e.target.value) })} />
                    </div>
                    <Button type="button" variant="ghost" aria-label={"Quitar fila " + (index + 1)}
                      onClick={() => (lineaConDatos(linea) ? setPorQuitar({ linea, index }) : quitar(linea, index))}>
                      Quitar
                    </Button>
                  </div>
                </fieldset>
              </CardContent>
            </Card>
          );
        })}
      </div>
      {porQuitar && (
        <ConfirmActionDialog
          open onOpenChange={(open) => { if (!open) setPorQuitar(null); }} variant="destructive"
          title={`¿Quitar fila ${porQuitar.index + 1}?`}
          description="Se eliminará el movimiento y sus datos capturados de esta lectura."
          confirmLabel="Quitar movimiento" cancelLabel="Conservar"
          onConfirm={() => { quitar(porQuitar.linea, porQuitar.index); setPorQuitar(null); }}
        />
      )}
    </div>
  );
}
