import { z } from "npm:zod@4.6.7";
import { consultaCompras, opcionesCompras, permisosCompras, salidaCompras, verificarCompra } from "./comprasNacionales.ts";
import type { Invoke, RespuestaHerramienta } from "./handler.ts";
import { falloCuota } from "./cuota.ts";
import { codigo, cursor, fecha, folio, paginacion } from "./paginas.ts";
import { escalares } from "./campos.ts";
import { ejecutarNc, esPasoNc, opcionesNc } from "./vinculosNc.ts";

type Data = Record<string, unknown>;
const id = z.uuid().toLowerCase();
const temporal = z.iso.datetime({ offset: true });
const original = z.enum(["reaprobar", "cerrar", "vincular"]);
const accion = z.enum([...original.options, ...permisosCompras]);
const permiso = accion.or(z.literal("atribuir_nc"));
type Permiso = z.infer<typeof permiso>;
const permisos = z.object({ permisos: z.array(permiso) });
const revision = z.string().regex(/^[a-f0-9]{64}$/);
const familia = z.literal("operativa");
const preparacion = z.strictObject({
  clave: id.describe("Identificador nuevo del intento. Reutilizar sólo para recuperar la misma propuesta."),
  embarque: id, accion: original, motivo: z.string().trim().min(20).max(400), factura: id.optional(), costo: id.optional(),
}).refine(p => (p.accion === "cerrar") === !p.factura && (p.accion === "vincular") === !!p.costo);
const filtros = z.strictObject({
  familia, inicio: fecha.optional(), fin: fecha.optional(), estado: codigo.optional(), cursor: cursor.optional(),
  embarque: id.optional(), factura: id.optional(),
}).refine(p => !!p.inicio === !!p.fin);
const entrada = { id, revision };
const instrucciones = "Requiere confirmación humana individual en el cliente. Si pierdes la respuesta consulta lc_estado con familia operativa e id. Nunca repitas la decisión.";
const opciones = [
  ...opcionesCompras,
  {
    name: "lc_preparar_operacion_embarque", paso: "preparar", schema: preparacion,
    description: "Prepara una sola operación sin modificar el embarque. Para reaprobar incluye factura. Para vincular incluye factura y costo. Para cerrar omite ambos. Muestra folios, efectos, bloqueos, advertencias y datos sin comprobar antes de solicitar autorización.",
  },
  {
    name: "lc_reaprobar_factura_proveedor", paso: "reaprobar",
    schema: z.strictObject({ ...entrada, autorizacion: z.literal("REAPROBAR FACTURA") }),
    description: "Reaprueba la compra pagada de la propuesta revisada. Conserva pago y movimiento. " + instrucciones,
  },
  {
    name: "lc_cerrar_embarque", paso: "cerrar",
    schema: z.strictObject({ ...entrada, autorizacion: z.literal("CERRAR EMBARQUE") }),
    description: "Cierre ordinario del embarque revisado. Bloquea la edición y afecta las comisiones. Muestra advertencias y solicita autorización separada del cierre. " + instrucciones,
  },
  {
    name: "lc_vincular_costo_proveedor", paso: "vincular",
    schema: z.strictObject({ ...entrada, autorizacion: z.literal("VINCULAR COSTO") }),
    description: "Vincula un costo libre a la compra pagada del mismo embarque. Puede dejar pendiente una nueva aprobación. " + instrucciones,
  },
  ...opcionesNc,
] as const;

export function esOperacion(nombre: unknown) {
  return opciones.some(t => t.name === nombre);
}

async function comprobar(canal: Invoke, digest: string): Promise<Permiso[]> {
  const r = await canal(digest, "contexto", {});
  const p = permisos.safeParse(r.data);
  return r.error || !p.success ? [] : p.data.permisos;
}

// La revisión de notas comparte el permiso de confirmación, nunca el de compras.
function requerido(paso: Permiso | "revisar_nc"): Permiso {
  return paso === "revisar_nc" ? "atribuir_nc" : paso;
}

export async function catalogoOperaciones(canal: Invoke | undefined, digest: string) {
  if (!canal) return [];
  const activas = await comprobar(canal, digest);
  return opciones.filter(t => {
    if ("permiso" in t) return activas.includes(t.permiso);
    return t.paso === "preparar" ? activas.some(p => original.safeParse(p).success) : activas.includes(requerido(t.paso));
  }).map(t => ({
    name: t.name, description: t.description,
    inputSchema: z.toJSONSchema(t.schema, { target: "draft-7", io: "input" }),
    annotations: { readOnlyHint: ["revisar_nc", "remanentes", "insumos_compra"].includes(t.paso),
      destructiveHint: !["preparar", "revisar_nc", "remanentes", "insumos_compra"].includes(t.paso), idempotentHint: true, openWorldHint: false },
  }));
}

const fila = z.object({
  id, familia, accion, estado: codigo, embarque: id, expediente: folio,
  creada: temporal, vence: temporal, factura: id.nullish(), acuse: id.nullish(), porVencer: z.boolean(),
});
const listado = z.object({ ...paginacion, filas: z.array(fila) });
const vista = z.object({
  id, familia, accion, revision, estado: codigo, embarque: id, expediente: folio, creada: temporal, vence: temporal,
  factura: id.nullish(), costo: id.nullish(), folioInterno: folio, elegible: z.boolean(),
  bloqueos: z.array(codigo), observaciones: z.array(codigo), sinComprobar: z.array(codigo),
  contenedores: z.array(z.object({ id, faltaDescarga: z.boolean(), faltaDevolucion: z.boolean() })),
});

function salida(r: Data, base: string) {
  const v = vista.parse(r);
  const saldos = z.object({
    cxp_pagada: z.array(z.object({ moneda: z.string(), saldo: z.union([z.number(), z.string()]) })).nullish(),
    cxc_cobrada: z.array(z.object({ moneda: z.string(), saldo: z.union([z.number(), z.string()]) })).nullish(),
  }).nullish().parse(r.saldos);
  const acuse = z.object({
    id, accion: accion.optional(), estadoEmbarque: z.string().optional(), aprobacion: codigo.optional(),
    observaciones: z.array(codigo).optional(), canal: z.literal("mcp").optional(),
  }).nullish().parse(r.acuse);
  if (acuse && (v.id !== acuse.id || (acuse.accion && acuse.accion !== v.accion))) throw Error("MCP_VERSION");
  const url = new URL("/embarques/" + v.embarque, base);
  url.searchParams.set("tab", "cierre");
  return {
    ...v, ...salidaCompras(v.accion, r), ...escalares(r, ["empresa", "estadoEmbarque", "moneda", "total", "saldo", "aprobacion", "importe",
      "bloqueaEdicion", "fijaComisiones", "subtotal", "partidas", "fechaPago", "pago", "movimiento", "vinculo", "perfil"]), saldos,
    url: url.href,
    ...(acuse ? {
      antes: salidaCompras(v.accion, r).antes ?? escalares(r, ["estadoEmbarque", "aprobacion", "vinculo"]),
      ...escalares(r.acuse, ["estadoEmbarque", "aprobacion", "vinculo"]),
      acuse: { ...acuse, ...salidaCompras(v.accion, r.acuse), ...escalares(r.acuse, [
        "embarque", "expediente", "factura", "costo", "vinculo", "estado", "saldo", "fechaPago", "pagos",
        "movimientos", "pago", "movimiento", "registrada", "comisionesRecalculadas",
      ]) },
    } : {}),
  };
}

type Acceso = { operaciones?: Invoke; digest: string; base: string; lecturas: { nombres: readonly string[] } };

function solicitud(nombre: unknown, args: unknown) {
  const herramienta = opciones.find(t => t.name === nombre);
  if (herramienta) {
    const datos = herramienta.schema.safeParse(args);
    if (!datos.success) return null;
    if ("permiso" in herramienta) return { paso: herramienta.paso, datos, requerida: herramienta.permiso };
    const paso = herramienta.paso;
    const requerida = paso === "preparar" ? original.parse("accion" in datos.data && datos.data.accion) : requerido(paso);
    return { paso, datos, requerida };
  }
  if (nombre !== "lc_estado" && nombre !== "lc_mis_solicitudes") return undefined;
  if (!z.object({ familia }).safeParse(args).success) return undefined;
  const lista = nombre === "lc_mis_solicitudes";
  const datos = (lista ? filtros : z.strictObject({ id, familia })).safeParse(args);
  return datos.success ? { paso: lista ? "listado" : "estado", datos, requerida: undefined } : null;
}

function respuesta(paso: string, r: Data, datos: Data, base: string) {
  const compra = consultaCompras(paso, r, datos);
  if (compra) return compra;
  verificarCompra(paso, r, datos);
  return paso === "listado" ? listado.parse(r) : salida(r, base);
}

export async function operar(nombre: unknown, args: unknown, acceso: Acceso): Promise<RespuestaHerramienta | null | undefined> {
  const pedido = solicitud(nombre, args);
  if (!pedido) return pedido;
  const { operaciones: canal, digest, base, lecturas } = acceso;
  if (!canal) return null;
  const { paso, datos, requerida } = pedido;
  const lista = paso === "listado";
  if (lista && !lecturas.nombres.includes("lc_mis_solicitudes")) return null;
  if (requerida && !(await comprobar(canal, digest)).includes(requerida)) return null;
  if (esPasoNc(paso)) return ejecutarNc(canal, digest, paso, datos.data, base);
  const r = await canal(digest, paso, datos.data);
  if (r.error || !r.data || r.data.error) return falloCuota(r) ?? { error: r.error ?? r.data?.error ?? "MCP_DATOS" };
  try {
    return { salida: respuesta(paso, r.data, datos.data, base) };
  } catch {
    return { error: "MCP_DATOS" };
  }
}
