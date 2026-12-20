import { exigirValuacionCompleta } from "../domain/valuacion";
import { avisoNcProveedorSinBase } from "@/lib/financial/baseNcProveedor";
import { formatCurrency } from "@/lib/formatters";
import type { EstadoResultados, ModoColumna, TotalER } from "@/features/profit/domain/estadoResultados";

const CERO_OPERATIVO: TotalER = {
  porModo: { "Marítimo": 0, "Aéreo": 0, "Terrestre": 0, "Otros": 0 },
  total: 0,
};

export function resultadosOperativos(data: EstadoResultados) {
  return {
    gastosOp: data.gastosOperativos ?? [],
    totalGastosOp: data.totalGastosOperativos ?? CERO_OPERATIVO,
    utilidadOp: data.utilidadOperativa ?? data.utilidad,
    margenOp: data.margenOperativo ?? data.margen,
  };
}

export function fmt(n: number): string {
  if (n === 0) return "—";
  return formatCurrency(n, "MXN");
}

export const ESTADO_RESULTADOS_CSV_HEADERS = [
  { key: "seccion", label: "Sección" },
  { key: "concepto", label: "Concepto" },
  { key: "maritimo", label: "Marítimo" },
  { key: "aereo", label: "Aéreo" },
  { key: "terrestre", label: "Terrestre" },
  { key: "otros", label: "Otros" },
  { key: "total", label: "Total" },
] as const;

export function buildEstadoResultadosCsvRows(data: EstadoResultados) {
  exigirValuacionCompleta(data);
  const rowOf = (
    seccion: string,
    concepto: string,
    f: { porModo: Record<ModoColumna, number>; total: number },
  ) => ({
    seccion,
    concepto,
    maritimo: f.porModo["Marítimo"].toFixed(2),
    aereo: f.porModo["Aéreo"].toFixed(2),
    terrestre: f.porModo["Terrestre"].toFixed(2),
    otros: f.porModo["Otros"].toFixed(2),
    total: f.total.toFixed(2),
  });
  const rows: Record<string, unknown>[] = [];
  const { gastosOp, totalGastosOp, utilidadOp, margenOp } = resultadosOperativos(data);
  if (data.notas_proveedor_sin_base?.length) rows.push({ seccion: "Advertencia", concepto: avisoNcProveedorSinBase(data.notas_proveedor_sin_base.length) });
  for (const r of data.ingresos) rows.push(rowOf("Ingresos", r.concepto, r));
  rows.push(rowOf("Ingresos", "TOTAL INGRESOS", data.totalIngresos));
  for (const r of data.costos) rows.push(rowOf("Costos", r.concepto, r));
  rows.push(rowOf("Costos", "TOTAL COSTOS", data.totalCostos));
  rows.push(rowOf("Resultado", "UTILIDAD BRUTA", data.utilidad));
  rows.push({
    seccion: "Resultado",
    concepto: "MARGEN %",
    maritimo: data.totalIngresos.porModo["Marítimo"] === 0 ? "No calculable" : data.margen.porModo["Marítimo"].toFixed(2),
    aereo: data.totalIngresos.porModo["Aéreo"] === 0 ? "No calculable" : data.margen.porModo["Aéreo"].toFixed(2),
    terrestre: data.totalIngresos.porModo["Terrestre"] === 0 ? "No calculable" : data.margen.porModo["Terrestre"].toFixed(2),
    otros: data.totalIngresos.porModo["Otros"] === 0 ? "No calculable" : data.margen.porModo["Otros"].toFixed(2),
    total: data.totalIngresos.total === 0 ? "No calculable" : data.margen.total.toFixed(2),
  });
  for (const r of gastosOp) rows.push(rowOf("Gastos operativos", r.concepto, r));
  rows.push(rowOf("Gastos operativos", "TOTAL GASTOS OPERATIVOS", totalGastosOp));
  rows.push(rowOf("Resultado", "UTILIDAD OPERATIVA", utilidadOp));
  rows.push({
    seccion: "Resultado",
    concepto: "MARGEN OPERATIVO %",
    maritimo: data.totalIngresos.porModo["Marítimo"] === 0 ? "No calculable" : margenOp.porModo["Marítimo"].toFixed(2),
    aereo: data.totalIngresos.porModo["Aéreo"] === 0 ? "No calculable" : margenOp.porModo["Aéreo"].toFixed(2),
    terrestre: data.totalIngresos.porModo["Terrestre"] === 0 ? "No calculable" : margenOp.porModo["Terrestre"].toFixed(2),
    otros: data.totalIngresos.porModo["Otros"] === 0 ? "No calculable" : margenOp.porModo["Otros"].toFixed(2),
    total: data.totalIngresos.total === 0 ? "No calculable" : margenOp.total.toFixed(2),
  });
  return rows;
}
