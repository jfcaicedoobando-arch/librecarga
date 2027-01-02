import { z } from "npm:zod@4.6.7";
import { escalares, select } from "./campos.ts";

type Datos = Record<string, unknown>;
const id = z.uuid().transform(v => v.toLowerCase());
const seleccion = {
  cuenta: id,
  linea: id.describe("UUID del cargo o abono verificado de la cuenta consultada."),
  contraparte: id.describe("UUID de la línea de la otra cuenta, según lc_revisar_traspasos."),
};
const distintas = (p: { linea: string; contraparte: string }) => p.linea !== p.contraparte;
const accion = "traspaso_historico";

export const herramientasTraspaso = [
  {
    name: "lc_revisar_traspasos",
    description: "Busca hasta 100 traspasos entre cuentas propias en estados verificados, máximo 366 días. Incluye cruces BBVA USD/MXN y líneas de la misma moneda relacionadas en Tesorería. Acota fechas o especifica una línea si truncado es verdadero.",
    schema: z.strictObject({ cuenta: id, inicio: z.iso.date(), fin: z.iso.date(), linea: id.optional() })
      .refine(p => p.inicio <= p.fin && Date.parse(p.fin) - Date.parse(p.inicio) <= 365 * 86_400_000),
    action: "consultar", view: "traspasos",
  },
  {
    name: "lc_previsualizar_traspaso",
    description: "Comprueba ambas evidencias del traspaso histórico. Revisa importes, monedas, tipo de cambio y saldos proyectados. Para proponer usa version como revision. No registra movimientos.",
    schema: z.strictObject(seleccion).refine(distintas),
    action: "consultar", view: "vista_traspaso",
  },
  {
    name: "lc_preparar_traspaso_historico",
    description: "Prepara una propuesta para documentar un traspaso ya realizado o completar los vínculos de un traspaso existente. Entrega el enlace de revisión en LibreCarga. La decisión se toma en la web.",
    schema: z.strictObject({
      ...seleccion,
      clave: id.describe("UUID único del intento. Reutilízalo sólo para recuperar la misma solicitud."),
      motivo: z.string().trim().min(20).max(400),
      revision: z.string().regex(/^[a-f0-9]{64}$/).describe("Copia version de lc_previsualizar_traspaso."),
    }).refine(distintas),
    action: "preparar", proposalAction: accion,
  },
  {
    name: "lc_detalle_traspaso",
    description: "Comprueba estado, folio, movimientos y pendientes de ambos lados del traspaso. Consulta después de autorizar o revertir en LibreCarga.",
    schema: z.strictObject({ traspaso: id }),
    action: "consultar", view: "detalle_traspaso",
  },
] as const;

function extremo(value: unknown) {
  return value == null ? null : escalares(value, [
    "cuenta", "alias", "moneda", "linea", "importe", "statementId", "version",
    "saldo", "proyectado", "movimiento", "pendiente",
  ]);
}

function par(value: unknown) {
  const { origen, destino } = select(value, ["origen", "destino"]);
  return {
    ...escalares(value, ["cuenta", "linea", "contraparte", "fecha", "estado", "referenciaCoincide",
      "tipoCambio", "traspaso", "folio", "aviso", "version", "recuperado"]),
    origen: extremo(origen), destino: extremo(destino),
  };
}

// Referencias y motivos quedan en la revisión del ERP, incluso al recuperar el acuse con clave.
export function salidaTraspaso(name: unknown, data: Datos) {
  if (name === "lc_revisar_traspasos") return {
    truncado: data.truncado !== false || !Array.isArray(data.pares),
    pares: Array.isArray(data.pares) ? data.pares.map(par) : [],
  };
  if (name === "lc_previsualizar_traspaso" || name === "lc_detalle_traspaso") return par(data);
  if (name !== "lc_preparar_traspaso_historico" &&
      !(name === "lc_estado" && (select(data.resumen, ["accion"]).accion === accion || data.accion === accion))) return;
  const { resultado } = select(data.acuse, ["resultado"]);
  return {
    ...escalares(data, ["id", "cuenta", "fecha", "estado", "version", "vence"]),
    resumen: { ...par(data.resumen), accion },
    acuse: data.acuse == null ? null : {
      ...escalares(data.acuse, ["estado", "traspaso", "folio"]),
      resultado: resultado == null ? null : par(resultado),
    },
  };
}

const solicitud = z.object({ cuenta: id, linea: id, fecha: z.iso.date() });

export function enlaceTraspaso(data: Datos, base: string) {
  if (select(data.resumen, ["accion"]).accion !== accion) return;
  const resumen = solicitud.safeParse(data.resumen);
  const propuesta = id.safeParse(data.id);
  if (!resumen.success || !propuesta.success) return data;
  const { cuenta, fecha, linea } = resumen.data;
  const link = new URL("/tesoreria/conciliacion", base);
  link.search = new URLSearchParams({ cuenta, mes: fecha.slice(0, 7), linea, fx: propuesta.data }).toString();
  return { ...data, revision: link.href };
}
