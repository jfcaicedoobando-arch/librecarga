import { useLayoutEffect, useRef, useState } from "react";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { importeInvalido } from "../domain/busquedaBancaria";
import { centavos, elegible, fechaHistorica, libre, partida, resto, type Apunte, type Bandeja, type Linea } from "../domain/evidencia";
import type { PagoLibro } from "../domain/libroPagos";
import { sugerirCobros, type GrupoCobros } from "../domain/sugerenciasCobros";
import { claveSoporteRep } from "../domain/soporteRep";
import type { useCobrosDelDia } from "./useCobrosDelDia";

export interface ParametrosReparto {
  editar?: (sucia: boolean) => void;
  cuenta?: string;
  soporteConRep?: boolean;
  soportePendiente?: (partidas: { movimiento: string; importe: number }[]) => boolean;
  linea: Linea;
  datos: Bandeja;
  detalle: string;
  aclaracion: boolean;
}

interface Opciones extends ParametrosReparto {
  libro?: ReturnType<typeof useCobrosDelDia>;
}

function distribuir(opciones: Apunte[], montos: Record<string, string>, l: Linea, detalle: string) {
  const elegidos = opciones.filter(m => Number(montos[m.id]) > 0);
  const partidas = elegidos.map(m => partida(l, m, Number(montos[m.id]), detalle));
  const total = partidas.reduce((a, x) => a + centavos(x.importe), 0);
  const saldo = resto(l) - total;
  const disponible = elegidos.length ? elegidos.reduce((sum, m) => sum + libre(m), 0) - total : null;
  const invalido = opciones.some(m => importeInvalido(m, montos[m.id]));
  const sinConfirmar = !detalle.trim() || !total || saldo < 0;
  return { partidas, elegidos, total, saldo, disponible, invalido, sinConfirmar };
}

function indexarCobros(pagos: PagoLibro[], moneda: string) {
  const porMovimiento = new Map<string, PagoLibro[]>();
  for (const p of pagos) {
    if (!p.movimiento_id || p.moneda !== moneda || p.es_ajuste || p.es_anticipo_aplicado) continue;
    const filas = porMovimiento.get(p.movimiento_id) ?? [];
    filas.push(p);
    porMovimiento.set(p.movimiento_id, filas);
  }
  return porMovimiento;
}

// El aviso depende del reparto real, incluso si se recompuso a mano. Un lote
// con varias facturas es un solo movimiento, pero tiene varios cobros.
function revisarAviso(l: Linea, elegidos: Apunte[], indice: Map<string, PagoLibro[]>) {
  const conteos = elegidos.map(m => m.cobros ?? indice.get(m.id)?.length ?? 0);
  const cobros = conteos.reduce((a, b) => a + b, 0);
  const previa = l.vinculos.some(v => !!v.cobros && !elegidos.some(m => m.id === v.movimiento));
  const requerido = l.importe > 0 && (cobros >= 2 || (cobros > 0 && previa));
  return { requerido, mixto: requerido && conteos.includes(0) };
}

function mismaSeleccion(g: GrupoCobros, partidas: ReturnType<typeof partida>[]) {
  return Object.keys(g.montos).length === partidas.length &&
    partidas.every(p => centavos(Number(g.montos[p.movimiento])) === centavos(p.importe));
}

function revisarSoporte(props: Opciones, reparto: ReturnType<typeof distribuir>, requerido: boolean, extracto?: string) {
  const pendiente = props.soportePendiente?.(reparto.partidas) ?? true;
  const requiereAviso = requerido || (!!props.soporteConRep && !pendiente);
  const soloExtracto = requiereAviso && reparto.elegidos.some(m => m.fecha !== props.linea.fecha);
  const faltaSoporte = requiereAviso && (pendiente || (soloExtracto && !props.soporteConRep) || (!!props.soporteConRep && !extracto));
  return { requiereAviso, faltaSoporte, soloExtracto };
}

function validar(props: Opciones, reparto: ReturnType<typeof distribuir>, grupo: string | undefined,
  documentos: Map<string, PagoLibro[]>, { cambio, extracto }: { cambio: boolean; extracto?: string }) {
  const { requerido, mixto } = revisarAviso(props.linea, reparto.elegidos, documentos);
  const { requiereAviso, faltaSoporte, soloExtracto } = revisarSoporte(props, reparto, !!grupo || requerido, extracto);
  const bloqueado = mixto || faltaSoporte || !!props.linea.revision?.aclaracion || props.aclaracion;
  const invalida = bloqueado || cambio || reparto.invalido || (!!props.libro?.isFetching && !!reparto.total);
  return { requiereAviso, faltaSoporte, soloExtracto, mixto, invalida };
}

export function useRepartoCobros(props: Opciones) {
  const { linea: l, datos, detalle, cuenta = "", libro, aclaracion } = props;
  const [montos, aplicar] = useState<Record<string, string>>({});
  const [sugerencia, elegir] = useState("");
  const opciones = datos.movimientos.filter(
    m => elegible(m) && libre(m) > 0 && !fechaHistorica(datos, m.fecha) && Math.sign(m.importe) === Math.sign(l.importe),
  );
  const pagos = libro?.isError ? undefined : libro?.data;
  const opcionesGrupo = sugerirCobros(l, opciones, pagos ?? [], datos.moneda, cuenta);
  const reparto = distribuir(opciones, montos, l, detalle);
  const documentos = indexarCobros(pagos ?? [], datos.moneda);
  const grupo = sugerencia || opcionesGrupo.grupos.find(g => mismaSeleccion(g, reparto.partidas))?.clave;
  const cambio = !!sugerencia && !opcionesGrupo.grupos.some(g => g.clave === sugerencia);
  const incompleto = Object.keys(montos).some(id => !!montos[id] && !opciones.some(m => m.id === id));
  const claveActual = (filas: PagoLibro[]) => claveSoporteRep(l, opciones, filas, datos.moneda, cuenta, reparto.partidas);
  const extracto = pagos && !aclaracion && !incompleto && !cambio && !reparto.invalido ? claveActual(pagos) : undefined;
  const { requiereAviso, faltaSoporte, soloExtracto, mixto, invalida } = validar(props, reparto, grupo, documentos, { cambio: incompleto || cambio, extracto });
  const actualizar = (nuevos: Record<string, string>, clave = "") => {
    props.editar?.(Object.values(nuevos).some(Boolean));
    elegir(clave);
    aplicar(nuevos);
  };
  const manual = (id: string, valor: string) => actualizar({ ...montos, [id]: valor });
  const sugerir = (g: GrupoCobros) => actualizar(g.montos, g.clave);
  const limpiar = () => actualizar({});

  // Una navegación, cambio de usuario o edición durante el cotejo invalida la continuación.
  const pendiente = useRef<symbol | null>(null);
  useLayoutEffect(() => () => { pendiente.current = null; },
    [l, cuenta, datos, montos, detalle, faltaSoporte, aclaracion, extracto, props.soporteConRep]);
  async function confirmar(enviar: () => void) {
    if (invalida || reparto.sinConfirmar) return;
    if ((!grupo && !props.soporteConRep) || !libro) return enviar();
    if (pendiente.current) return;
    const sesion = captureAuthDataScope(), intento = Symbol();
    pendiente.current = intento;
    const vigente = await libro.refetch();
    if (pendiente.current !== intento) return;
    pendiente.current = null;
    if (!vigente.isSuccess || !sesion.isCurrent()) return;
    if (props.soporteConRep && (!extracto || claveActual(vigente.data) !== extracto)) return;
    if (!grupo) return enviar();
    const actuales = sugerirCobros(l, opciones, vigente.data, datos.moneda, cuenta);
    // banco_operar bloquea y verifica versión de línea, movimiento y saldo en la transacción.
    if (actuales.grupos.some(g => g.clave === grupo)) enviar();
  }
  return { ...reparto, opciones, montos, cambio, opcionesGrupo, sugerencia, faltaSoporte, extracto,
    invalida, manual, sugerir, limpiar, confirmar, documentos, requiereAviso, soloExtracto, incompleto, mixto };
}
