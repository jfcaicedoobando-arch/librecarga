import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Input } from "@/components/ui/input";
import { MAX_LINEAS_PDF, MAX_PAGINAS_PDF, type LecturaPdf } from "../domain/estadoPdf";

type Linea = LecturaPdf["lines"][number];
const TAMANO = 20;

export function MovimientosEstadoPdf({ lineas, cambiar }: {
  lineas: Linea[];
  cambiar: (lineas: Linea[]) => void;
}) {
  const [pagina, ir] = useState(0);
  const ultima = Math.max(0, Math.ceil(lineas.length / TAMANO) - 1);
  const actual = Math.min(pagina, ultima);
  const inicio = actual * TAMANO;
  const visibles = lineas.slice(inicio, inicio + TAMANO);
  function modificar(index: number, cambio: Partial<Linea>) {
    cambiar(lineas.map((l, i) => i === index ? { ...l, ...cambio } : l));
  }
  function agregar() {
    ir(Math.floor(lineas.length / TAMANO));
    cambiar([...lineas, {
      id: crypto.randomUUID(), date: "", reference: "", description: "", amount: 0, page: lineas.at(-1)?.page ?? 1,
    }]);
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="font-medium">Movimientos ({lineas.length})</h4>
        <Button type="button" size="sm" variant="outline" disabled={lineas.length >= MAX_LINEAS_PDF} onClick={agregar}>
          Agregar movimiento
        </Button>
        {ultima > 0 && (
          <>
            <Button type="button" size="sm" variant="ghost" disabled={!actual} onClick={() => ir(actual - 1)}>
              Anterior
            </Button>
            <span>Filas {inicio + 1} a {inicio + visibles.length}</span>
            <Button type="button" size="sm" variant="ghost" disabled={actual === ultima} onClick={() => ir(actual + 1)}>
              Siguiente
            </Button>
          </>
        )}
      </div>
      <p>Usa importes positivos para abonos y negativos para cargos.</p>
      {lineas.length === 0 && <p>Sin movimientos capturados. Comprueba los conteos y los saldos del resumen.</p>}
      {visibles.map((linea, offset) => {
        const index = inicio + offset;
        return (
          <fieldset key={linea.id} className="grid min-w-0 grid-cols-2 gap-2 rounded-md border p-2 lg:grid-cols-12">
            <legend className="px-1 font-medium">Fila {index + 1}</legend>
            <label className="lg:col-span-1">
              Página
              <Input aria-label="Página" type="number" min={1} max={MAX_PAGINAS_PDF} value={linea.page || ""}
                onChange={(e) => modificar(index, { page: Number(e.target.value) })} />
            </label>
            <div className="space-y-1 lg:col-span-2">
              <label htmlFor={`${linea.id}-date`} className="block">Operación</label>
              <DatePickerMx
                id={`${linea.id}-date`}
                aria-label="Fecha"
                value={linea.date}
                onChange={(v) => modificar(index, { date: v })}
              />
            </div>
            <div className="space-y-1 lg:col-span-2">
              <label htmlFor={`${linea.id}-settlement`} className="block">Liquidación</label>
              <DatePickerMx
                id={`${linea.id}-settlement`}
                aria-label="Fecha de liquidación"
                value={linea.settlementDate ?? ""}
                onChange={(v) => modificar(index, { settlementDate: v || undefined })}
              />
            </div>
            <label className="col-span-2 lg:col-span-2">
              Descripción
              <Input aria-label="Descripción" type="text" value={linea.description} maxLength={1000}
                onChange={(e) => modificar(index, { description: e.target.value })} />
            </label>
            <label className="lg:col-span-2">
              Referencia
              <Input aria-label="Referencia" type="text" value={linea.reference} maxLength={250}
                onChange={(e) => modificar(index, { reference: e.target.value })} />
            </label>
            <label className="lg:col-span-2">
              Importe
              <Input aria-label="Importe" type="number" step="0.01" value={linea.amount || ""}
                onChange={(e) => modificar(index, { amount: Number(e.target.value) })} />
            </label>
            <Button type="button" variant="ghost" className="self-end" aria-label={"Quitar fila " + (index + 1)}
              onClick={() => cambiar(lineas.filter((_, i) => i !== index))}>
              Quitar
            </Button>
          </fieldset>
        );
      })}
    </div>
  );
}
