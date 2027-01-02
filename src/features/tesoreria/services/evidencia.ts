import { vincularReparto } from "./expedienteCobro";
import { z } from "zod";
import { captureAuthDataScope, captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { clienteConciliacion } from "@/services/conciliacion2027";
import { toDbJson } from "@/lib/supabase/cast";
import { bandeja, contrapartes, type AccionBanco } from "../domain/evidencia";
import { acuseApuntes, coincideAcuseApuntes, vistaApuntes, type PedidoApuntes, type VistaApuntes } from "../domain/apuntesExtracto";

const erroresBanco: Record<string, string> = {
  LC_BANCO_AVISO: "Completa el expediente del depósito con el desglose de los cobros y el aviso vigente.",
  LC_BANCO_IGNORADO: "Apunte ignorado. Revisa el motivo en el auxiliar antes de continuar.",
  LC_BANCO_CUENTA_MONEDA:
    "La moneda de la cuenta cambió. Revisa la cuenta original antes de comparar sus importes.",
  LC_BANCO_REVISAR:
    "Cambió la línea, la referencia o el saldo disponible. Revisa los importes actuales y vuelve a seleccionar.",
  LC_LOTE_PENDIENTE: "Actualiza el auxiliar y revisa el lote antes de vincular sus cobros.",
  LC_BANCO_EXCESO: "El importe supera el saldo disponible. Revisa las distribuciones antes de confirmar.",
  LC_BANCO_AMBIGUA: "La coincidencia dejó de ser única y exacta. Revisa el detalle de los candidatos.",
  LC_BANCO_ACLARACION: "Resuelve primero la aclaración y guarda su justificación.",
  LC_BANCO_TRASPASO: "Comprueba las dos cuentas, el sentido y las relaciones anteriores del traspaso.",
  LC_BANCO_TC: "El tipo de cambio debe convertir los USD al importe exacto en MXN. Comprueba la orden bancaria.",
  LC_BANCO_HISTORICA: "Revisa las fechas de la línea y el apunte. La operación histórica se coteja en LibrePaq.",
  LC_BANCO_PERMISO: "Revisa tu empresa activa y los permisos de Tesorería.",
  MCP_AMBIGUA: "Hay varios apuntes posibles. Revisa el auxiliar y vincula sólo el apunte que corresponda.",
  MCP_IGNORADO: "Hay un apunte ignorado. Revisa su motivo en el auxiliar.",
  MCP_VERSION: "Cambió la versión del extracto. Vuelve a revisar la operación.",
  MCP_REVISAR: "Revisa las líneas, los importes y los apuntes existentes antes de confirmar.",
  LC_PERIODO_CERRADO: "El periodo está cerrado. Consulta al despacho antes de corregirlo.",
  LC_PDF_DUPLICADO: "Ya hay un PDF para este periodo. Revisa el original antes de cargar otro archivo.",
};
export class ErrorBanco extends Error {}
import type { MovimientoParseado } from "../domain/import/bbva";
async function operar(cuenta: string, accion: string, datos: object) {
  const { data, error } = await clienteConciliacion().rpc("banco_operar", {
    p_cuenta: cuenta,
    p_accion: accion,
    p_datos: toDbJson(datos),
  });
  if (error)
    throw new ErrorBanco(
      erroresBanco[error.message] ?? "Revisa la cuenta, el periodo y los datos de la operación.",
    );
  return data;
}
async function leerOriginal(file: File) {
  if (!file.size || file.size > 8 * 1024 * 1024 || !/\.(xlsx|csv)$/i.test(file.name)) {
    throw new Error("Selecciona un CSV o XLSX de hasta 8 MB.");
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("No se pudo leer el original."));
    reader.readAsDataURL(file);
  });
}

export async function descargarOriginal(cuenta: string, linea: string, archivo: string) {
  const sesion = captureAuthOperationScope();
  const base64 = z.string().parse(await operar(cuenta, "original", { linea }));
  sesion.assertCurrent();
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const link = document.createElement("a");
  link.download = archivo;
  link.href = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export async function recibir(
  cuenta: string,
  moneda: string,
  file: File | undefined,
  filas: MovimientoParseado[],
) {
  if (!file) throw new Error("Selecciona otra vez el estado bancario.");
  const archivo = file.name;
  const sesion = captureAuthOperationScope();
  const original = await leerOriginal(file);
  sesion.assertCurrent();
  const fechas = filas.map((f) => f.fecha).sort();
  return z
    .object({ nuevas: z.number(), repetidas: z.number() })
    .parse(
      await operar(cuenta, "recibir", { archivo, original, moneda, filas, inicio: fechas[0], fin: fechas.at(-1) }),
    );
}
export async function revisar(cuenta: string, mes: string) {
  const inicio = mes + "-01",
    fin = new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5), 0)).toISOString().slice(0, 10);
  return bandeja.parse(await operar(cuenta, "revisar", { inicio, fin }));
}
export async function consultarContrapartes(cuenta: string, linea: string) {
  return contrapartes.parse(await operar(cuenta, "contrapartes", { linea }));
}

export async function previsualizarApuntes(cuenta: string, pedido: PedidoApuntes) {
  const sesion = captureAuthDataScope();
  sesion.assertCurrent();
  const vista = vistaApuntes.parse(await operar(cuenta, "previsualizar_apuntes_extracto", pedido));
  sesion.assertCurrent();
  const principal = vista.partidas.find(p => p.linea === pedido.linea);
  const otra = vista.partidas.find(p => p.linea !== pedido.linea);
  if (vista.cuenta !== cuenta || !principal || principal.naturaleza !== pedido.naturaleza ||
      otra?.linea !== pedido.contraparte) throw new ErrorBanco(erroresBanco.MCP_REVISAR);
  return vista;
}

export async function conciliarApuntes(vista: VistaApuntes, pedido: PedidoApuntes) {
  const sesion = captureAuthDataScope();
  sesion.assertCurrent();
  const acuse = acuseApuntes.parse(await operar(vista.cuenta, "conciliar_apuntes_extracto", {
    ...pedido, revision: vista.version, revisionConfirmada: true,
  }));
  sesion.assertCurrent();
  if (!coincideAcuseApuntes(vista, acuse)) throw new ErrorBanco(erroresBanco.MCP_REVISAR);
  return acuse;
}
export async function guardar(cuenta: string, accion: AccionBanco, datos: object) {
  const solicitud = { solicitud: crypto.randomUUID(), ...datos };
  if (accion === "confirmar" && "expediente" in datos && datos.expediente === true) {
    try {
      return z.object({ ok: z.literal(true) }).parse(await vincularReparto(solicitud));
    } catch {
      throw new ErrorBanco("Revisa el aviso o los REP, la versión del PDF y el saldo de cada cobro antes de volver a vincular.");
    }
  }
  return z.object({ ok: z.literal(true) }).parse(await operar(cuenta, accion, solicitud));
}
