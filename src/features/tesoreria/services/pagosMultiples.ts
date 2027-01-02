import { roundMoney, sumarMontos } from "@/lib/financial/financialUtils";
import type { Candidato, MovimientoBBVA } from "../domain/conciliacionTypes";
import { referenciaUtil } from "../domain/evidenciaConciliacion";
import { admiteAsociacion } from "../domain/alcanceConciliacion";
import { rangoFechasIso, TOLERANCIA_DIAS } from "../domain/tolerancia";
import { monedaDeCuenta } from "./sugerirCandidatos";
import { candidatosCxc, candidatosCxp } from "./sugerirCandidatos.consultas";

type Resultado = { aviso: string; pagos?: Candidato[] };

function datosValidos(mov: MovimientoBBVA, cargo: number, abono: number) {
  return mov.cuenta_bancaria_id && mov.organization_id && admiteAsociacion(mov) &&
    Number.isFinite(cargo) && Number.isFinite(abono) &&
    ((cargo > 0 && abono === 0) || (abono > 0 && cargo === 0));
}

// La referencia se compara literalmente en BD. Nunca probar combinaciones de importes.
export async function buscarPagosMultiples(mov: MovimientoBBVA): Promise<Resultado> {
  const cuenta = mov.cuenta_bancaria_id;
  const cargo = Number(mov.cargo), abono = Number(mov.abono);
  const monto = cargo || abono;
  if (!datosValidos(mov, cargo, abono)) {
    return { aviso: "Revisa la cuenta y el importe del movimiento pendiente." };
  }
  if (!referenciaUtil(mov.referencia)) return { aviso: "Se necesita una referencia bancaria específica." };
  const moneda = await monedaDeCuenta(cuenta);
  if (!moneda) return { aviso: "No se confirmó la moneda de la cuenta." };
  const { desde, hasta } = rangoFechasIso(mov.fecha, TOLERANCIA_DIAS);
  const consultar = cargo ? candidatosCxp : candidatosCxc;
  const { candidatos, truncado } = await consultar({
    cuenta, moneda, monto, min: 0.01, max: Number.MAX_SAFE_INTEGER,
    fechaMov: mov.fecha, desdeIso: desde, hastaIso: hasta,
    transferencia: { referencia: mov.referencia, organizacion: mov.organization_id },
  });
  if (truncado) return { aviso: "Lista incompleta. Revisa la referencia en cartera." };
  const primero = candidatos[0];
  if (!primero || candidatos.length < 2) return { aviso: "No hay varios pagos libres con esta cuenta, moneda y referencia." };
  if (!primero.contraparteId || candidatos.some(p => p.contraparteId !== primero.contraparteId ||
      p.fecha !== primero.fecha || p.delta_dias > TOLERANCIA_DIAS || !Number.isFinite(p.monto) ||
      p.monto <= 0 || roundMoney(p.monto) !== p.monto) ||
      new Set(candidatos.map(p => p.pago_id)).size !== candidatos.length) {
    return { aviso: "Los pagos no comparten un tercero y fecha verificables o hay datos ambiguos. Revisa la cartera." };
  }
  if (sumarMontos(candidatos.map(p => p.monto)) !== monto) {
    return { aviso: "La suma de los pagos con esa referencia difiere del movimiento bancario." };
  }
  return { aviso: "La suma coincide. Contrasta los folios con el soporte en cartera. No se ha vinculado ningún pago.", pagos: candidatos };
}
