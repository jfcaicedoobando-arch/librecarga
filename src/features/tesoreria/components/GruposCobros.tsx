import { formatDate } from "@/lib/formatters";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { formatoImporteRevision } from "../domain/import/importesRevision";
import type { GrupoCobros } from "../domain/sugerenciasCobros";

interface Props {
  grupos: GrupoCobros[];
  moneda: string;
  incompleta: boolean;
  elegir: (grupo: GrupoCobros) => void;
  seleccion?: string;
}

export function GruposCobros({ grupos, moneda, incompleta, elegir, seleccion }: Props) {
  if (!grupos.length && !incompleta) return null;
  return (
    <div className="lc-comparison space-y-2">
      <p className="font-medium">Cobros que suman el pendiente</p>
      <p>Con extracto y REP, cada pago puede diferir hasta dos días naturales del depósito.</p>
      {incompleta && <p role="status">Búsqueda limitada e incompleta. Puede haber otros repartos. Acota los apuntes por folio o importe.</p>}
      {grupos.length > 1 && <p>Hay varias combinaciones. Identifica el grupo con el aviso del cliente o con el extracto y los REP.</p>}
      {grupos.map((g, i) => (
        <div key={g.clave} className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
          <div className="min-w-0 flex-1 basis-48 [overflow-wrap:anywhere]">
            <p className="font-medium">{g.cliente} · {g.folios.join(", ")}</p>
            <p>Fecha de pago · {g.fechas.map(f => formatDate(f)).join(" · ")}</p>
            <p className="tabular-nums">
              {Object.values(g.montos).map(m => formatoImporteRevision(Number(m), moneda)).join(" + ")}
            </p>
            <p>
              {g.referencia && "Misma referencia. "}
              {g.mencionados ? `La línea menciona ${g.mencionados} de ${g.folios.length} folios.`
                : "Sin folios identificados en la línea."} Confirma el desglose.
            </p>
          </div>
          <Button type="button" variant="outline" size="sm" aria-pressed={seleccion === g.clave}
            onClick={() => elegir(g)}>
            {seleccion === g.clave ? "Grupo seleccionado" : `Revisar grupo ${i + 1}`}
          </Button>
        </div>
      ))}
    </div>
  );
}

export function SaldosDistribucion({ moneda, saldo, disponible }: {
  moneda: string;
  saldo: number;
  disponible: number | null;
}) {
  return (
    <div role="status" aria-live="polite" className="space-y-2 tabular-nums">
      <p className="font-medium">Saldos después de esta distribución</p>
      <div className="flex flex-wrap gap-3 border-y py-3">
        <div className="flex-1 basis-40">
          <p className="flex flex-wrap justify-between gap-x-2">
            <span>{saldo < 0 ? "Exceso en el banco" : "Pendiente en el banco"}</span>
            <span className="whitespace-nowrap font-medium">{formatoImporteRevision(Math.abs(saldo) / 100, moneda)}</span>
          </p>
        </div>
        <div className="flex-1 basis-40">
          <p className="flex flex-wrap justify-between gap-x-2">
            <span>Auxiliar seleccionado</span>
            <span className="whitespace-nowrap font-medium">{disponible === null ? "Sin selección" : `Disponible ${formatoImporteRevision(disponible / 100, moneda)}`}</span>
          </p>
        </div>
      </div>
      {saldo === 0 && disponible !== null && disponible > 0 && (
        <Alert variant="warning">
          <AlertDescription>
            Revisar diferencia. El PDF queda cubierto y aún hay saldo libre en el auxiliar.
            Comprueba el desglose y los ajustes antes de vincular.
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
