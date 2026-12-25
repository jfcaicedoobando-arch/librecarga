import { useState } from "react";
import { Button } from "@/components/ui/button";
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
  return (
    <>
      <p>
        Distribuye entre apuntes existentes del mismo sentido. Comprueba el beneficiario y la fecha antes de
        vincular.
      </p>
      {!opciones.length && (
        <p>Sin apuntes disponibles. Comprueba la cuenta y la fecha o registra una aclaración.</p>
      )}
      <div className="max-h-52 overflow-auto">
        {opciones.map((m) => (
          <label key={m.id} className="flex items-center justify-between gap-2 border-b py-1">
            {m.fecha} · {m.referencia} {m.concepto} · disponible{" "}
            {formatoImporteRevision(libre(m) / 100, datos.moneda)}
            <input
              className="w-32 rounded border p-1"
              type="number"
              min={0}
              max={libre(m) / 100}
              step="0.01"
              value={montos[m.id] ?? ""}
              onChange={(e) => aplicar({ ...montos, [m.id]: e.target.value })}
            />
          </label>
        ))}
      </div>
      <p>Por aplicar {formatoImporteRevision(saldo / 100, datos.moneda)}</p>
      <Button
        disabled={invalida || !detalle.trim() || !total || saldo < 0}
        onClick={() => enviar("confirmar", { modo: "remesa", partidas })}
      >
        Confirmar distribución de {formatoImporteRevision(total / 100, datos.moneda)}
      </Button>
    </>
  );
}
