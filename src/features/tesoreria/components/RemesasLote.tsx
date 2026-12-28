import { useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { centavos, resto } from "../domain/evidencia";
import { useRevisionMes } from "../hooks/useRevisionMes";
import type { DatosLote } from "../services/revisionLote";

function cobrosComparables(v: DatosLote) {
  if (["origen", "fiscal", "reemplazo"].includes(v.bloqueo ?? "")) return null;
  const bajas = v.aplicaciones.filter(a => a.baja);
  if (bajas.length !== v.bajas || bajas.some(a => !a.reemplazo || !a.individual)) return null;
  if (new Set(bajas.map(a => a.reemplazo)).size !== bajas.length) return null;
  const individuales = bajas.reduce((s, a) => s + centavos(a.monto), 0);
  return centavos(v.vigente) + individuales;
}

export function RemesasLote({ vista }: { vista: DatosLote }) {
  const [abierto, abrir] = useState(false);
  const cobros = cobrosComparables(vista);
  return <div className="space-y-1 rounded-md border bg-background p-3">
    <p className="font-medium">Remesas por aclarar</p>
    <p>La diferencia del auxiliar se calcula con las aplicaciones del lote. Para repartir los depósitos se necesita el desglose de cada aviso de remesa.</p>
    {cobros != null && <>
      <Button variant="link" className="min-h-11 px-0" aria-expanded={abierto} onClick={() => abrir(!abierto)}>
        {abierto ? "Cerrar comparación" : "Comparar depósitos del día"}
      </Button>
      {abierto && <Comparacion vista={vista} cobros={cobros} />}
    </>}
  </div>;
}

function Comparacion({ vista: v, cobros }: { vista: DatosLote; cobros: number }) {
  const mes = v.fecha.slice(0, 7);
  const { q } = useRevisionMes(v.cuenta, mes);
  const [seleccion, marcar] = useState<string[]>([]);
  if (q.isFetching) return <p role="status">Leyendo el estado bancario…</p>;
  if (q.isError || !q.data || q.data.moneda !== v.moneda) return <p role="alert">No se pudo verificar el estado bancario.</p>;
  const filas = q.data.filas.filter(f => f.fecha === v.fecha && f.importe > 0 && !f.vinculos.length);
  const elegidas = filas.filter(f => seleccion.includes(f.id));
  const depositos = elegidas.reduce((s, f) => s + resto(f), 0);
  const monto = (n: number) => formatCurrency(n / 100, v.moneda);
  return <div className="space-y-1">
    <p>Depósitos sin aplicar del {formatDate(v.fecha)}. Selecciona los que quieras comparar. Esto no vincula ni asigna dinero.</p>
    {!filas.length && <p>Sin depósitos disponibles para comparar.</p>}
    {filas.map(f => <div key={f.id} className="flex flex-wrap items-center justify-between gap-1">
      <label className="flex min-h-11 items-center gap-2 wrap-anywhere">
        <input type="checkbox" checked={seleccion.includes(f.id)}
          onChange={() => marcar(prev => prev.includes(f.id) ? prev.filter(id => id !== f.id) : [...prev, f.id])} />
        {monto(resto(f))} · {f.referencia || f.concepto}
      </label>
      <Link className="text-primary underline" to={"/tesoreria/conciliacion?" + new URLSearchParams({ cuenta: v.cuenta, mes, linea: f.id })}>Ver línea</Link>
    </div>)}
    {!!elegidas.length && <div role="status" className="space-y-1 border-t pt-2 tabular-nums">
      <p>Depósitos seleccionados · {monto(depositos)}</p>
      <p>Lote vigente más reemplazos · {monto(cobros)}</p>
      <p className="font-medium">Depósitos menos cobros · {monto(depositos - cobros)}</p>
    </div>}
  </div>;
}
