/** Texto de los resultados del diagnóstico de cierre. */
import { z } from "zod";
import { decimalPersistido as decimal } from "@/lib/financial/decimalPersistido";
import { esRegistro } from "@/lib/domain/registros";
import Decimal from "decimal.js";
import { roundMoney } from "@/lib/financial/financialUtils";
import { formatCurrencySafe, formatPercent } from "@/lib/formatters";
const fmtMoney = (n: unknown, moneda = "MXN"): string => formatCurrencySafe(n, moneda);

export const pick = (d: unknown, key: string): unknown =>
  esRegistro(d) ? d[key] : undefined;

const saldoMoneda = z.object({
  moneda: z.string().optional(), total: decimal.optional(), pagado: decimal.optional(),
  saldo: decimal.optional(), notas_credito: decimal.optional(), facturas_pendientes: decimal.optional(),
  facturas_sin_cobertura: decimal.optional(), pagos_sin_tipo_cambio: decimal.optional(),
  notas_sin_tipo_cambio: decimal.optional(), reparto_proporcional: z.boolean().optional(),
});
type SaldoPorMoneda = z.infer<typeof saldoMoneda>;
function readPorMoneda(d: unknown): SaldoPorMoneda[] | null {
  const arr = pick(d, "por_moneda");
  const result = saldoMoneda.array().safeParse(arr);
  return result.success ? result.data : null;
}

function fmtSaldoPorMoneda(rows: SaldoPorMoneda[], umbral = 0.01, sinCobertura = false): string | null {
  const partes = rows
    .filter((r) => Number(r.saldo ?? 0) > umbral
      || (sinCobertura && Number(r.facturas_sin_cobertura ?? 0) > 0 && Number(r.saldo) > 0))
    .map((r) => fmtMoney(r.saldo, (r.moneda ?? "MXN").toUpperCase()));
  return partes.length > 0 ? partes.join(" + ") : null;
}

/**
 * v13.545.2 — Nota informativa: facturas marcadas como "Pagada" que no tienen
 * el pago capturado en tesorería (histórico conciliado fuera del sistema).
 */
function notaPagadasSinPago(d: unknown): string | null {
  const n = Number(pick(d, "pagadas_sin_pago_registrado") ?? 0);
  if (n <= 0) return null;
  return `${n} factura(s) se dan por cobradas por su estado "Pagada" (sin pago capturado)`;
}

export const fmtCxc = (d: unknown): string | null => {
  const nota = notaPagadasSinPago(d);
  const rows = readPorMoneda(d);
  if (rows) {
    const pendientes = rows.reduce((n, r) => n + Number(r.facturas_pendientes ?? 0), 0);
    const saldoTxt = fmtSaldoPorMoneda(rows.map((r) => ({ ...r, saldo: roundMoney(Number(r.saldo ?? 0)) })), 0);
    const partes: string[] = [];
    if (pendientes > 0) partes.push(`${pendientes} factura(s) por cobrar`);
    if (saldoTxt) partes.push(`saldo ${saldoTxt}`);
    if (nota) partes.push(nota);
    return partes.length > 0 ? partes.join(" · ") : null;
  }

  // Legacy shape (retrocompat con caché): asume MXN.
  const total = Number(pick(d, "total") ?? 0);
  const pagado = Number(pick(d, "pagado") ?? 0);
  const saldo = roundMoney(new Decimal(total).minus(pagado).toNumber());
  const facturas = pick(d, "facturas_pendientes");
  const partes: string[] = [];
  if (Number(facturas) > 0) partes.push(`${facturas} factura(s) por cobrar`);
  if (saldo > 0) partes.push(`saldo ${fmtMoney(saldo)}`);
  return partes.length > 0 ? partes.join(" · ") : null;
};
export const fmtCxp = (d: unknown): string | null => {
  const rows = readPorMoneda(d);
  if (rows) {
    const pendientes = rows.reduce((n, r) => n + Number(r.facturas_pendientes ?? 0), 0);
    const saldoTxt = fmtSaldoPorMoneda(rows, 0.01, true);
    const partes: string[] = [];
    if (pendientes > 0) partes.push(`${pendientes} factura(s) de proveedor por pagar`);
    if (saldoTxt) partes.push(`monto ${saldoTxt}`);
    const sinTc = rows.reduce((n, r) => n + Number(r.pagos_sin_tipo_cambio ?? 0) + Number(r.notas_sin_tipo_cambio ?? 0), 0);
    if (sinTc > 0) partes.push("Conversión pendiente en pagos o notas de crédito");
    if (rows.some((r) => r.reparto_proporcional)) partes.push("Importes atribuidos proporcionalmente; los pagos y notas de crédito corresponden a la factura");
    return partes.length > 0 ? partes.join(" · ") : null;
  }
  const finiteOrZero = (k: string) => { const n = Number(pick(d, k) ?? 0); return Number.isFinite(n) ? n : 0; };
  const saldo = Decimal.max(new Decimal(finiteOrZero("total")).minus(finiteOrZero("pagado")).minus(finiteOrZero("notas_credito")), 0).toNumber();
  const facturas = pick(d, "facturas_pendientes");
  const partes: string[] = [];
  if (Number(facturas) > 0) partes.push(`${facturas} factura(s) de proveedor por pagar`);
  if (saldo > 0.01) partes.push(`monto ${fmtMoney(saldo)}`);
  return partes.length > 0 ? partes.join(" · ") : null;
};

export const fmtDocs = (d: unknown): string | null => {
  const faltantes = pick(d, "faltantes") ?? pick(d, "docs_faltantes") ?? pick(d, "pendientes");
  if (Array.isArray(faltantes) && faltantes.length > 0) {
    return `${faltantes.length} documento(s) faltante(s): ${faltantes.slice(0, 3).join(", ")}${
      faltantes.length > 3 ? "…" : ""
    }`;
  }
  if (Number(faltantes) > 0) return `${faltantes} documento(s) faltante(s)`;
  return null;
};

export const fmtMargen = (d: unknown): string | null => {
  const utilidad = pick(d, "utilidad");
  const minimo = pick(d, "minimo");
  if (utilidad != null && minimo != null) {
    return `Utilidad actual ${fmtMoney(utilidad)} (mínimo ${fmtMoney(minimo)})`;
  }
  return null;
};

export const fmtVentaPendientes = (d: unknown): string | null => {
  const p = Number(pick(d, "pendientes") ?? 0);
  const ep = Number(pick(d, "en_proforma") ?? 0);
  // P1-1: conceptos marcados como facturados cuya factura sigue en borrador
  // (sin emitir). Se reportan aparte para que el paso no parezca completo.
  const sinEmitir = Number(pick(d, "facturados_sin_emitir") ?? 0);
  const partes: string[] = [];
  if (p > 0) partes.push(`${p} concepto(s) pendiente(s)`);
  if (ep > 0) partes.push(`${ep} en proforma sin facturar`);
  if (sinEmitir > 0) partes.push(`${sinEmitir} en factura borrador (sin emitir)`);
  return partes.length > 0 ? partes.join(" · ") : null;
};

export const fmtSinFactura = (d: unknown): string | null => {
  const n = Number(pick(d, "sin_factura") ?? pick(d, "pendientes") ?? 0);
  if (n > 0) return `${n} concepto(s) sin factura de proveedor`;
  return null;
};

// v13.347.0 — Buzón CxP del embarque (facturas de proveedor recibidas).
export const fmtEntrantesPendientes = (d: unknown): string | null => {
  const n = Number(pick(d, "pendientes") ?? 0);
  if (n > 0) {
    const dias = Number(pick(d, "dias_max") ?? 0);
    const base = `${n} factura(s) del buzón sin capturar`;
    return dias > 0 ? `${base} · el más antiguo lleva ${dias} día(s)` : base;
  }
  // v13.381.1 — Buzón vacío con costos sin respaldo: no es "nada pendiente".
  if (pick(d, "buzon_vacio") === true) {
    const sin = Number(pick(d, "costos_sin_factura") ?? 0);
    const cola = sin > 0 ? ` · ${sin} costo(s) siguen sin factura` : "";
    return `El buzón está vacío: aún no se ha capturado ninguna factura de proveedor${cola}`;
  }
  return null;
};

export const fmtEntrantesEvidencia = (d: unknown): string | null => {
  const n = Number(pick(d, "proveedores_sin_evidencia") ?? 0);
  if (n <= 0) return null;
  const nombres = pick(d, "proveedores");
  if (Array.isArray(nombres) && nombres.length > 0) {
    const muestra = nombres.slice(0, 3).map(String).join(", ");
    return `${n} proveedor(es) sin archivo recibido ni factura vigente vinculada: ${muestra}${nombres.length > 3 ? "…" : ""}`;
  }
  return `${n} proveedor(es) sin archivo recibido ni factura vigente vinculada`;
};

export const fmtContenedores = (d: unknown): string | null => {
  const sin = Number(pick(d, "contenedores_incompletos") ?? pick(d, "sin_datos") ?? 0);
  if (sin > 0) return `${sin} contenedor(es) sin peso/volumen`;
  return null;
};

export const fmtContenedoresFechas = (d: unknown): string | null => {
  const sin = Number(pick(d, "contenedores_sin_fechas") ?? 0);
  if (sin > 0) return `${sin} contenedor(es) sin fecha de descarga o devolución`;
  return null;
};

export const fmtRepPendientes = (d: unknown): string | null => {
  const n = Number(pick(d, "pendientes") ?? 0);
  if (n > 0) return `${n} pago(s) PPD sin REP timbrado`;
  return null;
};

// B-042: reglas actuales de la RPC validar_cierre_embarque (20260723051800).
export const fmtComisionesNoDefinitivas = (d: unknown): string | null => {
  const n = Number(pick(d, "no_definitivas") ?? 0);
  if (n > 0) return `${n} comisión(es) devengada(s) pendiente(s) de pasar a definitiva`;
  return null;
};

export const fmtMargenMinimoPct = (d: unknown): string | null => {
  const pct = pick(d, "margen_pct");
  const min = pick(d, "minimo_pct");
  const utilidad = pick(d, "utilidad_mxn");
  const venta = pick(d, "venta_mxn");
  if (pct == null && min == null) return null;
  // Auditoría ELEXP00250: sin facturas de venta emitidas la venta real es 0 y el
  // margen no existe. Antes se mostraba sólo «Margen actual —», que se leía como
  // una falla del sistema en lugar de «todavía no hay qué medir».
  if (pct == null && (venta == null || Number(venta) <= 0)) {
    return `Aún no hay facturas de venta emitidas: la utilidad real no se puede calcular todavía (mínimo ${formatPercent(Number(min ?? 0), 2)})`;
  }
  const partes: string[] = [];
  partes.push(`Margen actual ${pct == null ? "—" : formatPercent(Number(pct), 2)} (mínimo ${formatPercent(Number(min ?? 0), 2)})`);
  if (utilidad != null) partes.push(`utilidad ${fmtMoney(utilidad)}`);
  return partes.join(" · ");
};
