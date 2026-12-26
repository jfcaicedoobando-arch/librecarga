import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { formatDate } from "@/lib/formatters";
import { formatoImporteRevision } from "../domain/import/importesRevision";
import { centavos, fechaHistorica, libre, partida, resto, type AccionBanco, type Bandeja, type Linea } from "../domain/evidencia";

export function DistribuirEvidencia({
  linea: l,
  datos,
  enviar,
  detalle,
  aclaracion,
}: {
  linea: Linea;
  datos: Bandeja;
  enviar: (tipo: AccionBanco, datos: object) => void;
  detalle: string;
  aclaracion: boolean;
}) {
  const [montos, aplicar] = useState<Record<string, string>>({});
  const opciones = datos.movimientos.filter(
    (m) => !fechaHistorica(datos, m.fecha) && Math.sign(m.importe) === Math.sign(l.importe),
  );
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
  if (!resto(l) || l.revision?.historica || fechaHistorica(datos, l.fecha)) return null;
  const importeTotal = formatoImporteRevision(total / 100, datos.moneda);
  const confirmacion = total > 0 && saldo === 0 && partidas.length === 1
    ? `Vincular ${l.importe < 0 ? "cargo" : "abono"} por ${importeTotal}`
    : `Confirmar distribución de ${importeTotal}`;
  return (
    <section className="space-y-2 rounded-md border p-3" aria-label="Vincular con el auxiliar">
      <SectionHeading as="h3" variant="subsection">Vincular con el auxiliar</SectionHeading>
      <p>
        Coteja la fecha, la referencia y el beneficiario u ordenante antes de vincular. Si el cargo o el abono
        corresponde a varios apuntes, indica cuánto aplica a cada uno.
      </p>
      {!opciones.length && (
        <p>Sin apuntes disponibles. Comprueba la cuenta y la fecha o registra una aclaración.</p>
      )}
      <div className="max-h-52 overflow-auto overscroll-contain">
        {opciones.map((m) => {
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
                  Usar importe disponible
                </Button>
              </div>
            </div>
          );
        })}
      </div>
      <p className="tabular-nums">Por aplicar {formatoImporteRevision(saldo / 100, datos.moneda)}</p>
      <Button type="button"
        disabled={invalida || !detalle.trim() || !total || saldo < 0}
        onClick={() => enviar("confirmar", { modo: "remesa", partidas })}
      >
        {confirmacion}
      </Button>
    </section>
  );
}
