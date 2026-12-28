import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { formatDate } from "@/lib/formatters";
import { formatoImporteRevision } from "../domain/import/importesRevision";
import { centavos, fechaHistorica, libre, partida, resto, type AccionBanco, type Bandeja, type Linea } from "../domain/evidencia";
import { importeInvalido } from "../domain/busquedaBancaria";
import { AyudaApunte } from "./AyudaApunte";
import { ListaDistribucion } from "./ListaDistribucion";

function etiqueta(total: number, saldo: number, cantidad: number, importe: number, moneda: string) {
  if (!total) return "Confirmar distribución";
  if (saldo < 0) return "El importe excede el saldo disponible";
  const monto = formatoImporteRevision(total / 100, moneda);
  if (saldo === 0 && cantidad === 1) return `Vincular ${importe < 0 ? "cargo" : "abono"} por ${monto}`;
  return `Confirmar distribución ${saldo ? "parcial" : "completa"} de ${monto}`;
}

function Resumen({ linea, total, saldo, cantidad, moneda }: {
  linea: Linea; total: number; saldo: number; cantidad: number; moneda: string;
}) {
  const importe = centavos(linea.importe);
  const vinculado = importe - resto(linea);
  const porcentaje = Math.min(100, Math.floor((total + vinculado) * 1000 / importe) / 10);
  const monto = (valor: number) => formatoImporteRevision(valor / 100, moneda);
  return (
    <div className="sticky top-16 z-10 space-y-2 rounded-md border bg-background p-2 tabular-nums shadow-sm">
      <p className="font-medium [overflow-wrap:anywhere]">
        {formatDate(linea.fecha)}{linea.referencia && <span className="font-mono"> · Ref. {linea.referencia}</span>}
        {" · "}{linea.importe < 0 ? "Cargo" : "Abono"} {monto(importe)}
      </p>
      <div role="status" aria-atomic="true" className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {vinculado > 0 && <span>Ya vinculado {monto(vinculado)}</span>}
        <span>{cantidad} {cantidad === 1 ? "elegido" : "elegidos"} · {monto(total)}</span>
        <strong className={saldo < 0 ? "text-destructive" : "text-foreground"}>
          {saldo < 0 ? "Exceso" : "Por aplicar"} {monto(Math.abs(saldo))}
        </strong>
        <span className="text-muted-foreground">{porcentaje}% distribuido</span>
      </div>
      <Progress className="h-1.5" aria-label="Porcentaje distribuido con la selección" value={porcentaje} />
    </div>
  );
}

interface Props {
  captura?: ReactNode;
  linea: Linea;
  datos: Bandeja;
  enviar: (tipo: AccionBanco, datos: object) => void;
  detalle: string;
  aclaracion: boolean;
  irANota: () => void;
}

function Avisos({ faltaNota, invalida, aclaracion, irANota }: {
  faltaNota: boolean; invalida: boolean; aclaracion: boolean; irANota: () => void;
}) {
  return (
    <>
      {invalida && <p role="alert">Revisa los importes capturados, incluidos los que quedan fuera del filtro.</p>}
      {aclaracion && <p role="status">En aclaración. No puedes confirmar mientras falte el soporte.</p>}
      {faltaNota && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="status">Escribe la justificación del soporte para confirmar.</p>
          <Button type="button" size="sm" variant="outline" onClick={irANota}>Ir a la justificación</Button>
        </div>
      )}
    </>
  );
}

function AvisoLote({ datos, linea }: { datos: Bandeja; linea: Linea }) {
  if (linea.importe < 0 || !datos.fechasLotePendiente?.includes(linea.fecha)) return null;
  return <p role="status" className="rounded-md bg-muted p-2">Hay un lote de esta fecha por revisar. Su abono y los posibles reemplazos quedan fuera de la selección. Abre el lote desde el auxiliar antes de registrar otro cobro.</p>;
}

function distribuible(datos: Bandeja, l: Linea) {
  return resto(l) > 0 && !l.revision?.historica && !fechaHistorica(datos, l.fecha);
}

export function DistribuirEvidencia({ linea: l, datos, enviar, detalle, aclaracion, captura, irANota }: Props) {
  const [montos, aplicar] = useState<Record<string, string>>({});
  if (!distribuible(datos, l)) return null;
  const opciones = datos.movimientos.filter(
    (m) => libre(m) > 0 && !fechaHistorica(datos, m.fecha) && Math.sign(m.importe) === Math.sign(l.importe),
  );
  const coincide = (m: (typeof opciones)[number]) => m.fecha === l.fecha && libre(m) === resto(l);
  const primeras = opciones.filter(coincide);
  // Los filtros sólo cambian la vista. El reparto y las restricciones siempre usan la lista completa.
  const partidas = opciones
    .filter((m) => Number(montos[m.id]) > 0)
    .map((m) => partida(l, m, Number(montos[m.id]), detalle));
  const total = partidas.reduce((a, x) => a + centavos(x.importe), 0);
  const saldo = resto(l) - total;
  const invalida = opciones.some(m => importeInvalido(m, montos[m.id]));
  const bloqueada = l.revision?.aclaracion || aclaracion || invalida;
  const puedeCrear = !primeras.length && !bloqueada && !total;
  return (
    <section className="space-y-3 rounded-md border p-3" aria-label="Vincular con el auxiliar">
      <SectionHeading as="h3" variant="subsection">Vincular con el auxiliar</SectionHeading>
      <p className="font-medium [overflow-wrap:anywhere]">{l.concepto}</p>
      <Resumen linea={l} total={total} saldo={saldo} cantidad={partidas.length} moneda={datos.moneda} />
      <AvisoLote datos={datos} linea={l} />
      <p>Revisa la referencia y la contraparte antes de elegir uno o varios apuntes.</p>
      {primeras.length > 0 && <p className="font-medium">Misma fecha e importe disponible · {primeras.length}</p>}
      {opciones.length ? (
        <ListaDistribucion opciones={[...primeras, ...opciones.filter(m => !coincide(m))]} exactas={primeras.length}
          fecha={l.fecha} saldo={saldo} moneda={datos.moneda} montos={montos}
          aplicar={(id, valor) => aplicar(prev => ({ ...prev, [id]: valor }))} />
      ) : (
        <p>Sin apuntes disponibles. Comprueba la cuenta y la fecha o registra una aclaración.</p>
      )}
      <Avisos invalida={invalida} aclaracion={aclaracion} faltaNota={total > 0 && !detalle.trim()} irANota={irANota} />
      <Button type="button" className="h-auto min-h-11 max-w-full whitespace-normal"
        disabled={bloqueada || !detalle.trim() || !total || saldo < 0}
        onClick={() => enviar("confirmar", { modo: "remesa", partidas })}
      >
        {etiqueta(total, saldo, partidas.length, l.importe, datos.moneda)}
      </Button>
      <AyudaApunte cargo={l.importe < 0} fecha={l.fecha} captura={puedeCrear ? captura : null} />
    </section>
  );
}
