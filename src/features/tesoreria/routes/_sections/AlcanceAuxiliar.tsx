import { useId } from "react";
import { Button } from "@/components/ui/button";
import { MonthPickerMx } from "@/components/ui/month-picker-mx";
import { auxiliarCsv } from "../../services/auxiliarCsv";
import { descargarBlob } from "@/lib/downloadBlob";
import { formatDate } from "@/lib/formatters";
import { notifyError } from "@/lib/ui/appFeedback";
import { fechasAuxiliar, alcances } from "../../domain/alcanceConciliacion";
import { nombreMesBancario } from "../../domain/periodoBancarioUrl";
import type { useAlcanceAuxiliar } from "../../hooks/useAlcanceAuxiliar";

interface Props {
  vista: ReturnType<typeof useAlcanceAuxiliar>;
  moneda: string;
  apertura?: string;
  mes: string;
  cambiarMes?: (mes: string) => void;
}

function exportar({ vista, moneda }: Props) {
  const { data, isError } = vista.filas;
  if (isError || !data?.length) return;
  try {
    const csv = auxiliarCsv(data, moneda, fechasAuxiliar(vista.rango));
    const nombre = ["auxiliar", vista.rango.desde ?? "historico", vista.rango.hasta, vista.estado, vista.sentido, moneda];
    descargarBlob(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8;" }), nombre.filter(Boolean).join("-") + ".csv");
  } catch (error) {
    notifyError(undefined, { title: "No se pudo generar el CSV", method: "AUXILIAR_CSV", error });
  }
}

export function AlcanceAuxiliar(props: Props) {
  const { vista: v, moneda, apertura, mes, cambiarMes } = props;
  const id = useId();
  const etiquetas = {
    mes: nombreMesBancario(mes) ?? "Mes seleccionado",
    inicio: "Desde el saldo inicial",
    historico: "Todo el histórico",
  };
  return <div className="space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      {cambiarMes && <div className="flex max-w-full items-center gap-2">
        <label htmlFor={id}>Mes</label>
        <MonthPickerMx id={id} value={mes} clearable={false} onChange={cambiarMes} />
      </div>}
      <div className="flex flex-wrap gap-1" role="group" aria-label="Periodo del auxiliar">
        {alcances.map(op => <Button key={op} type="button" size="sm" variant={v.alcance === op ? "secondary" : "outline"}
          className="min-h-11 md:min-h-9" aria-pressed={v.alcance === op} disabled={op === "inicio" && !apertura}
          onClick={() => void v.cambiar({ alcance: op })}>{etiquetas[op]}</Button>)}
      </div>
      <Button type="button" variant="outline" size="sm" className="min-h-11 md:ml-auto md:min-h-9"
        disabled={v.filas.isError || !v.filas.data?.length} onClick={() => exportar(props)}>
        Exportar selección CSV ({v.filas.isError ? "—" : v.filas.data?.length ?? 0})
      </Button>
    </div>
    <p className="text-body-sm text-muted-foreground">{fechasAuxiliar(v.rango)} · {moneda}
      {v.alcance === "historico" && apertura && " · Los movimientos anteriores al " + formatDate(apertura) + " no afectan el saldo."}
    </p>
  </div>;
}
