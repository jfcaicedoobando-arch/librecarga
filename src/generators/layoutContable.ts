/**
 * Generador de "Layout contable" para el contador.
 *
 * Exporta facturas en un CSV plano con los campos que típicamente requiere
 * la póliza contable / pre-CFDI. No timbra ni genera XML CFDI 4.0.
 *
 * v8.205.0 — P0.4 auditoría: la hidratación de datos vive en
 * `services/facturas/exports.ts`. Este archivo es puramente presentación.
 */
import { exportToCsv } from "@/generators/exportCsv";
import { fetchLayoutContableData, type FacturaListItem } from "@/features/facturacion/services";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { todayLocalISO } from "@/lib/date/today";
import { notifyWarning } from "@/lib/ui/appFeedback";

const HEADERS = [
  { key: "folio", label: "Folio" },
  { key: "fecha_emision", label: "Fecha emisión" },
  { key: "periodo", label: "Periodo (YYYY-MM)" },
  { key: "tipo_comprobante", label: "Tipo comprobante" },
  { key: "rfc", label: "RFC receptor" },
  { key: "razon_social", label: "Razón social receptor" },
  { key: "subtotal", label: "Subtotal" },
  { key: "iva", label: "IVA trasladado" },
  { key: "ret_isr", label: "ISR retenido" },
  { key: "ret_iva", label: "IVA retenido" },
  { key: "total", label: "Total" },
  { key: "moneda", label: "Moneda" },
  { key: "tipo_cambio", label: "Tipo de cambio" },
  { key: "forma_pago", label: "Forma de pago" },
  { key: "metodo_pago", label: "Método de pago" },
  { key: "uso_cfdi", label: "Uso CFDI" },
  { key: "expediente", label: "Expediente" },
  { key: "referencia_bl", label: "Referencia BL" },
  { key: "estado", label: "Estado" },
];

function resolverTipoCambio(moneda: string, tipoCambio: number | null): string {
  const tc = Number(tipoCambio ?? 0);
  if (moneda === "MXN") return (tc || 1).toFixed(4);
  return tc > 1 ? tc.toFixed(4) : "";
}

function money2(valor: number | null | undefined): string {
  return Number(valor ?? 0).toFixed(2);
}

function textOrEmpty(valor: string | null | undefined): string {
  return valor ?? "";
}

function mapFacturaToLayoutRow(
  f: Awaited<ReturnType<typeof fetchLayoutContableData>>["facturas"][number],
  rfcByClienteId: Map<string, string>,
) {
  const subtotal = Number(f.subtotal ?? 0);
  const iva = Number(f.iva ?? 0);
  const retIsr = Number(f.ret_isr ?? 0);
  const retIva = Number(f.ret_iva ?? 0);
  const total = Number(f.total ?? subtotal + iva - retIsr - retIva);
  const rfcFallback = f.cliente_id ? rfcByClienteId.get(f.cliente_id) ?? "" : "";

  return {
    folio: f.numero,
    fecha_emision: f.fecha_emision,
    periodo: f.fecha_emision?.slice(0, 7) ?? "",
    tipo_comprobante: "I", // Ingreso
    rfc: f.rfc_cliente || rfcFallback,
    razon_social: textOrEmpty(f.cliente_nombre),
    subtotal: money2(subtotal),
    iva: money2(iva),
    ret_isr: money2(retIsr),
    ret_iva: money2(retIva),
    total: money2(total),
    moneda: f.moneda,
    tipo_cambio: resolverTipoCambio(f.moneda, f.tipo_cambio),
    forma_pago: textOrEmpty(f.forma_pago),
    metodo_pago: textOrEmpty(f.metodo_pago),
    uso_cfdi: textOrEmpty(f.uso_cfdi),
    expediente: textOrEmpty(f.expediente),
    referencia_bl: textOrEmpty(f.referencia_bl),
    estado: f.estado,
  };
}

/**
 * Descarga un layout contable CSV con los IDs de factura recibidos.
 */
export async function exportarLayoutContable(
  facturas: FacturaListItem[],
  scope = captureAuthOperationScope(),
): Promise<void> {
  if (facturas.length === 0) return;

  const { facturas: full, rfcByClienteId } = await fetchLayoutContableData(
    facturas.map((f) => f.id), scope,
  );
  scope.assertCurrent();

  // v13.821.7 — Avisar si hay facturas en moneda extranjera con TC inválido (null/0/1).
  const invalidas = full.filter((f) => f.moneda !== "MXN" && (!f.tipo_cambio || Number(f.tipo_cambio) <= 1));
  if (invalidas.length > 0) {
    notifyWarning(undefined, {
      title: "Tipo de cambio inválido",
      description: `Hay ${invalidas.length} factura(s) en moneda extranjera con tipo de cambio 1 o vacío. La celda quedará vacía.`,
    });
  }

  const csvRows = full.map((f) => mapFacturaToLayoutRow(f, rfcByClienteId));

  exportToCsv(
    `layout_contable_${todayLocalISO()}.csv`,
    HEADERS,
    csvRows,
  );
}
