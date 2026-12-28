import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { formatDate } from "@/lib/formatters";
import { formatoImporteRevision } from "../domain/import/importesRevision";
import { centavos, fechaHistorica, libre, resto, type AccionBanco, type Bandeja, type Linea } from "../domain/evidencia";
import { useRepartoCobros, type ParametrosReparto } from "../hooks/useRepartoCobros";
import { useCobrosDelDia } from "../hooks/useCobrosDelDia";
import { GruposCobros, SaldosDistribucion } from "./GruposCobros";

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

interface Props extends ParametrosReparto {
  avisoId?: string;
  expediente?: (partidas: { movimiento: string; importe: number }[]) => ReactNode;
  captura?: ReactNode;
  enviar: (tipo: AccionBanco, datos: object) => void;
}

export function DistribuirEvidencia(props: Props) {
  const { cuenta, datos, linea } = props;
  if (!distribuible(datos, linea)) return null;
  return cuenta && linea.importe > 0 && (!datos.cierre || datos.cierre < linea.fecha)
    ? <ConLibro {...props} cuenta={cuenta} /> : <Reparto {...props} />;
}

function ConLibro(props: Props & { cuenta: string }) {
  const libro = useCobrosDelDia(props.cuenta, props.linea.fecha);
  return <Reparto {...props} libro={libro} />;
}

function Reparto(props: Props & { libro?: ReturnType<typeof useCobrosDelDia> }) {
  const { linea: l, datos, enviar, detalle, captura, expediente, libro } = props;
  const [verOtros, mostrarOtros] = useState(false);
  const { opciones, montos, sugerencia, opcionesGrupo, cambio, partidas, total, saldo, disponible,
    faltaSoporte, invalida, sinConfirmar, sugerir, manual, limpiar, confirmar } = useRepartoCobros(props);
  const { primeras, otras, desplegado, mostrarMas } = agrupar(opciones, l, montos, verOtros);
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
      <p className="tabular-nums">Pendiente actual del PDF {formatoImporteRevision(resto(l) / 100, datos.moneda)}</p>
      <p>Revisa la referencia y la contraparte antes de elegir uno o varios apuntes.</p>
      {libro?.isError && <p role="status">No se pudo consultar el libro de pagos. Revisa los apuntes manualmente.</p>}
      <GruposCobros {...opcionesGrupo} moneda={datos.moneda} seleccion={sugerencia} elegir={sugerir} />
      {cambio && <p role="alert">Cambió el grupo. Revisa los cobros y vuelve a seleccionarlos.</p>}
      {Object.values(montos).some(Boolean) && (
        <Button type="button" size="sm" variant="ghost" onClick={limpiar}>Limpiar reparto</Button>
      )}
      {primeras.length > 0 && (
        <p className="text-body-sm font-medium">
          Misma fecha e importe disponible · {primeras.length}
        </p>
      )}
      {puedeCrear(primeras.length, invalida, total) && captura}
      {!opciones.length && (
        <p>Sin apuntes disponibles. Comprueba la cuenta y la fecha o registra una aclaración.</p>
      )}
      <div className="max-h-80 overflow-auto overscroll-contain">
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
                  onChange={(e) => manual(m.id, e.target.value)}
                />
                <Button type="button" size="sm" variant="outline"
                  disabled={!disponible || centavos(actual) === disponible}
                  onClick={() => manual(m.id, String(disponible / 100))}>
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
      <SaldosDistribucion saldo={saldo} disponible={disponible} moneda={datos.moneda} />
      {expediente?.(partidas)}
      {faltaSoporte && <p role="status">Completa el expediente para vincular el grupo.</p>}
      <AyudaConfirmar total={total} detalle={detalle} />
      <Button type="button" className="h-auto min-h-11 max-w-full whitespace-normal"
        disabled={invalida || sinConfirmar}
        onClick={() => void confirmar(() => enviar("confirmar", { modo: "remesa", partidas, ...(sugerencia && { expediente: true, avisoId: props.avisoId }) }))}
      >
        {confirmacion}
      </Button>
    </section>
  );
}
