import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { formatDate } from "@/lib/formatters";
import { formatoImporteRevision } from "../domain/import/importesRevision";
import { centavos, fechaHistorica, libre, partida, resto, type AccionBanco, type Bandeja, type Linea } from "../domain/evidencia";

function agrupar(opciones: Bandeja["movimientos"], l: Linea, montos: Record<string, string>, verOtros: boolean) {
  const coincide = (m: (typeof opciones)[number]) => m.fecha === l.fecha && libre(m) === resto(l);
  const primeras = opciones.filter(coincide);
  const otras = opciones.filter(m => !coincide(m));
  const mostrarMas = primeras.length > 0 && otras.length > 0 && !otras.some(m => !!montos[m.id]);
  const desplegado = !mostrarMas || verOtros;
  return { primeras, otras, desplegado, mostrarMas };
}

function etiqueta(total: number, saldo: number, cantidad: number, importe: number, moneda: string) {
  if (total === 0) return "Confirmar distribución";
  const monto = formatoImporteRevision(total / 100, moneda);
  return saldo === 0 && cantidad === 1
    ? `Vincular ${importe < 0 ? "cargo" : "abono"} por ${monto}`
    : `Confirmar distribución de ${monto}`;
}

function distribuible(datos: Bandeja, l: Linea) {
  return resto(l) > 0 && !l.revision?.historica && !fechaHistorica(datos, l.fecha);
}

function AyudaConfirmar({ total, detalle }: { total: number; detalle: string }) {
  if (!total || detalle.trim()) return null;
  return <p role="status">Escribe la justificación del soporte para confirmar.</p>;
}

function AvisoLote({ datos, linea }: { datos: Bandeja; linea: Linea }) {
  if (linea.importe < 0 || !datos.fechasLotePendiente?.includes(linea.fecha)) return null;
  return <p role="status" className="rounded-md bg-muted p-2">Hay un lote de esta fecha por revisar. Su abono y los posibles reemplazos quedan fuera de la selección. Abre el lote desde el auxiliar antes de registrar otro cobro.</p>;
}

function puedeCrear(coincidencias: number, invalida: boolean, total: number) {
  return !coincidencias && !invalida && !total;
}

export function DistribuirEvidencia({
  linea: l,
  datos,
  enviar,
  detalle,
  aclaracion,
  captura,
}: {
  captura?: ReactNode;
  linea: Linea;
  datos: Bandeja;
  enviar: (tipo: AccionBanco, datos: object) => void;
  detalle: string;
  aclaracion: boolean;
}) {
  const [montos, aplicar] = useState<Record<string, string>>({});
  const [verOtros, mostrarOtros] = useState(false);
  const opciones = datos.movimientos.filter(
    (m) => libre(m) > 0 && !fechaHistorica(datos, m.fecha) && Math.sign(m.importe) === Math.sign(l.importe),
  );
  const { primeras, otras, desplegado, mostrarMas } = agrupar(opciones, l, montos, verOtros);
  const partidas = opciones
    .filter((m) => Number(montos[m.id]) > 0)
    .map((m) => partida(l, m, Number(montos[m.id]), detalle));
  const total = partidas.reduce((a, x) => a + centavos(x.importe), 0);
  const saldo = resto(l) - total;
  const invalida =
    l.revision?.aclaracion ||
    aclaracion ||
    opciones.some(
      (m) => montos[m.id] && (!/^\d+(?:\.\d{1,2})?$/.test(montos[m.id]) || centavos(+montos[m.id]) > libre(m)),
    );
  if (!distribuible(datos, l)) return null;
  const confirmacion = etiqueta(total, saldo, partidas.length, l.importe, datos.moneda);
  return (
    <section className="space-y-2 rounded-md border p-3" aria-label="Vincular con el auxiliar">
      <SectionHeading as="h3" variant="subsection">Vincular con el auxiliar</SectionHeading>
      <p className="font-medium [overflow-wrap:anywhere]">
        {l.concepto} · {formatDate(l.fecha)} ·{" "}
        <span className="whitespace-nowrap tabular-nums">
          {l.importe < 0 ? "Cargo" : "Abono"} {formatoImporteRevision(Math.abs(l.importe), datos.moneda)}
        </span>
      </p>
      <AvisoLote datos={datos} linea={l} />
      <p>Revisa la referencia y la contraparte antes de elegir uno o varios apuntes.</p>
      {primeras.length > 0 && (
        <p className="text-body-sm font-medium">
          Misma fecha e importe disponible · {primeras.length}
        </p>
      )}
      {puedeCrear(primeras.length, invalida, total) && captura}
      {!opciones.length && (
        <p>Sin apuntes disponibles. Comprueba la cuenta y la fecha o registra una aclaración.</p>
      )}
      <div className="max-h-52 overflow-auto overscroll-contain">
        {(desplegado ? [...primeras, ...otras] : primeras).map((m) => {
          const actual = partidas.find((partida) => partida.movimiento === m.id)?.importe ?? 0;
          const disponible = Math.max(0, Math.min(libre(m), saldo + centavos(actual)));
          return (
            <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-2">
              <Label htmlFor={`dist-${m.id}`} className="min-w-0 flex-1 font-normal [overflow-wrap:anywhere]">
                {[formatDate(m.fecha), m.concepto].filter(Boolean).join(" · ")}
                {m.referencia && <> · Ref. <span className="font-mono">{m.referencia}</span></>}
                <span className="block tabular-nums text-muted-foreground">
                  Disponible {formatoImporteRevision(libre(m) / 100, datos.moneda)}
                </span>
              </Label>
              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                <Input
                  id={`dist-${m.id}`}
                  className="w-32 tabular-nums"
                  type="number"
                  min={0}
                  max={libre(m) / 100}
                  step="0.01"
                  value={montos[m.id] ?? ""}
                  onChange={(e) => aplicar({ ...montos, [m.id]: e.target.value })}
                />
                <Button type="button" size="sm" variant="outline"
                  disabled={!disponible || centavos(actual) === disponible}
                  onClick={() => aplicar({ ...montos, [m.id]: String(disponible / 100) })}>
                  Aplicar {formatoImporteRevision(disponible / 100, datos.moneda)}
                </Button>
              </div>
            </div>
          );
        })}
      </div>
      {mostrarMas && (
        <Button type="button" size="sm" variant="ghost" aria-expanded={verOtros} onClick={() => mostrarOtros(!verOtros)}>
          {verOtros ? "Ocultar otros apuntes" : `Otros apuntes para distribuir (${otras.length})`}
        </Button>
      )}
      <p className="tabular-nums">Por aplicar {formatoImporteRevision(saldo / 100, datos.moneda)}</p>
      <AyudaConfirmar total={total} detalle={detalle} />
      <Button type="button" className="h-auto min-h-11 max-w-full whitespace-normal"
        disabled={invalida || !detalle.trim() || !total || saldo < 0}
        onClick={() => enviar("confirmar", { modo: "remesa", partidas })}
      >
        {confirmacion}
      </Button>
    </section>
  );
}
