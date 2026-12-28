import { useLayoutEffect, useRef, useState } from "react";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { centavos, fechaHistorica, libre, partida, resto, type Apunte, type Bandeja, type Linea } from "../domain/evidencia";
import { sugerirCobros, type GrupoCobros } from "../domain/sugerenciasCobros";
import type { useCobrosDelDia } from "./useCobrosDelDia";

export interface ParametrosReparto {
  cuenta?: string;
  soportePendiente?: (partidas: { movimiento: string; importe: number }[]) => boolean;
  linea: Linea;
  datos: Bandeja;
  detalle: string;
  aclaracion: boolean;
}

interface Opciones extends ParametrosReparto {
  libro?: ReturnType<typeof useCobrosDelDia>;
}

function montoInvalido(m: Apunte, valor: string) {
  return !!valor && (!/^\d+(?:\.\d{1,2})?$/.test(valor) || centavos(+valor) > libre(m));
}

function distribuir(opciones: Apunte[], montos: Record<string, string>, l: Linea, detalle: string) {
  const elegidos = opciones.filter(m => Number(montos[m.id]) > 0);
  const partidas = elegidos.map(m => partida(l, m, Number(montos[m.id]), detalle));
  const total = partidas.reduce((a, x) => a + centavos(x.importe), 0);
  const saldo = resto(l) - total;
  const disponible = elegidos.length ? elegidos.reduce((sum, m) => sum + libre(m), 0) - total : null;
  const invalido = opciones.some(m => montoInvalido(m, montos[m.id]));
  const sinConfirmar = !detalle.trim() || !total || saldo < 0;
  return { partidas, total, saldo, disponible, invalido, sinConfirmar };
}

function bloqueos(props: Opciones, partidas: ReturnType<typeof partida>[], sugerencia: string) {
  const faltaSoporte = !!sugerencia && props.soportePendiente?.(partidas);
  const bloqueado = !!(faltaSoporte || props.linea.revision?.aclaracion || props.aclaracion);
  return { bloqueado, faltaSoporte };
}

export function useRepartoCobros(props: Opciones) {
  const { linea: l, datos, detalle, cuenta = "", libro, aclaracion } = props;
  const [montos, aplicar] = useState<Record<string, string>>({});
  const [sugerencia, elegir] = useState("");
  const opciones = datos.movimientos.filter(
    m => libre(m) > 0 && !fechaHistorica(datos, m.fecha) && Math.sign(m.importe) === Math.sign(l.importe),
  );
  const pagos = libro?.isError ? undefined : libro?.data;
  const opcionesGrupo = sugerirCobros(l, opciones, pagos ?? [], datos.moneda, cuenta);
  const reparto = distribuir(opciones, montos, l, detalle);
  const { bloqueado, faltaSoporte } = bloqueos(props, reparto.partidas, sugerencia);
  const cambio = !!sugerencia && !opcionesGrupo.grupos.some(g => g.clave === sugerencia);
  const invalida = bloqueado || cambio || reparto.invalido || (!!sugerencia && !!libro?.isFetching);
  const manual = (id: string, valor: string) => { elegir(""); aplicar({ ...montos, [id]: valor }); };
  const sugerir = (g: GrupoCobros) => { aplicar(g.montos); elegir(g.clave); };
  const limpiar = () => { aplicar({}); elegir(""); };

  // Una navegación, cambio de usuario o edición durante el cotejo invalida la continuación.
  const pendiente = useRef<symbol | null>(null);
  useLayoutEffect(() => () => { pendiente.current = null; },
    [l, cuenta, datos, montos, detalle, faltaSoporte, aclaracion]);
  async function confirmar(enviar: () => void) {
    if (!sugerencia || !libro) return enviar();
    if (pendiente.current) return;
    const sesion = captureAuthDataScope(), intento = Symbol();
    pendiente.current = intento;
    const vigente = await libro.refetch();
    if (pendiente.current !== intento) return;
    pendiente.current = null;
    if (!vigente.isSuccess || !sesion.isCurrent()) return;
    const actuales = sugerirCobros(l, opciones, vigente.data, datos.moneda, cuenta);
    // banco_operar bloquea y verifica versión de línea, movimiento y saldo en la transacción.
    if (actuales.grupos.some(g => g.clave === sugerencia)) enviar();
  }
  return { ...reparto, opciones, montos, cambio, opcionesGrupo, sugerencia, faltaSoporte,
    invalida, manual, sugerir, limpiar, confirmar };
}
