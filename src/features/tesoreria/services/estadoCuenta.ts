/**
 * Servicio del estado de cuenta bancario (v13.450.0).
 * Lee la RPC `estado_cuenta_bancario`, que calcula el saldo inicial del
 * periodo y el saldo corrido movimiento por movimiento en SQL.
 */
import { filasDeRegistros, registroOpcional } from "@/lib/domain/registros";
import { supabase } from "@/integrations/supabase/client";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { conIndicadoresAuxiliar } from "./repAuxiliar";
import type {
  EstadoCuentaBancario,
  MovimientoEstadoCuenta,
} from "@/features/tesoreria/domain/estadoCuenta";

export type { EstadoCuentaBancario } from "@/features/tesoreria/domain/estadoCuenta";

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function montoDisponible(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function str(v: unknown): string | null {
  return typeof v === "string" && v !== "" ? v : null;
}

function mapMovimiento(row: Record<string, unknown>): MovimientoEstadoCuenta {
  return {
    id: String(row.id),
    fecha: String(row.fecha),
    concepto: str(row.concepto),
    referencia: str(row.referencia),
    cargo: num(row.cargo),
    abono: num(row.abono),
    estado_conciliacion: String(row.estado_conciliacion ?? "Pendiente"),
    saldo_corrido: num(row.saldo_corrido),
    pago_factura_lote_id: str(row.pago_factura_lote_id),
    pago_factura_id: str(row.pago_factura_id),
    pago_proveedor_id: str(row.pago_proveedor_id),
    anticipo_proveedor_id: str(row.anticipo_proveedor_id),
    pago_proveedor_lote_id: str(row.pago_proveedor_lote_id),
  };
}

export async function fetchEstadoCuentaBancario(
  cuentaBancariaId: string,
  desde: string,
  hasta: string,
): Promise<EstadoCuentaBancario> {
  const sesion = captureAuthDataScope();
  const { data, error } = await supabase.rpc("estado_cuenta_bancario", {
    p_cuenta_bancaria_id: cuentaBancariaId,
    p_desde: desde,
    p_hasta: hasta,
  });
  if (error) throw error;
  const raw = registroOpcional(data) ?? {};
  const estado = mapEstadoCuenta(raw, cuentaBancariaId, desde, hasta);
  return { ...estado, movimientos: await conIndicadoresAuxiliar(estado.movimientos, sesion) };
}

function mapEstadoCuenta(
  raw: Record<string, unknown>, cuentaBancariaId: string, desde: string, hasta: string,
): EstadoCuentaBancario {
  const movs = filasDeRegistros(raw.movimientos);
  const corte = str(raw.fecha_saldo_inicial);
  // Derivar también de las fechas protege el despliegue gradual frente a una
  // RPC anterior que todavía devuelva la apertura como saldo histórico.
  const sinCobertura = raw.cobertura_historica === "sin_cobertura" || Boolean(corte && hasta < corte);
  const importe = sinCobertura ? () => null : montoDisponible;
  const cobertura = sinCobertura ? "sin_cobertura" : corte && desde < corte ? "parcial" : "completa";
  return {
    cuenta_id: String(raw.cuenta_id ?? cuentaBancariaId),
    alias: String(raw.alias ?? ""),
    banco: String(raw.banco ?? ""),
    moneda: String(raw.moneda ?? "MXN"),
    // La RPC recorta `desde` al corte del saldo inicial cuando el periodo
    // pedido empieza antes del arranque de la cuenta.
    desde: sinCobertura ? desde : str(raw.desde) ?? desde,
    desde_solicitado: desde,
    hasta,
    cobertura_historica: cobertura,
    saldo_inicial: importe(raw.saldo_inicial),
    total_entradas: importe(raw.total_entradas),
    total_salidas: importe(raw.total_salidas),
    saldo_final: importe(raw.saldo_final),
    fecha_saldo_inicial: corte,
    movimientos_previos_corte: num(raw.movimientos_previos_corte),
    movimientos: sinCobertura ? [] : movs.map(mapMovimiento),
  };
}
