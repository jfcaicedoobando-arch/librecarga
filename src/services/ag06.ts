import { z } from "zod";
import { clienteConciliacion } from "@/services/conciliacion2027";

const objeto = z.record(z.string(), z.unknown());
const formato = z.object({
  id: z.uuid(), version: z.string().regex(/^[a-f0-9]{64}$/),
  accion: z.enum(["pago_historico", "anticipo_proveedor", "reasignar", "factura_proveedor"]),
  estado: z.enum(["pendiente", "vencida", "registrada", "rechazada", "desactualizada"]),
  datos: objeto, resumen: objeto, facturaId: z.uuid().optional(), acuse: objeto.nullish(),
});

export type PropuestaAG06 = z.infer<typeof formato>;

async function solicitar(id: string, accion: "detalle" | "aprobar" | "rechazar", version?: string, factura?: string) {
  const { data, error } = await clienteConciliacion().rpc("ag06_propuesta", {
    p_id: z.uuid().parse(id), p_accion: accion, p_version: version ?? null, p_factura: factura ?? null,
  });
  if (error) throw new Error(error.message.startsWith("MCP_")
    ? "La propuesta cambió, venció o no pertenece a tu sesión. Vuelve a consultar el expediente."
    : "No se pudo verificar la operación. Revisa el acuse y los datos antes de reintentar.");
  return objeto.parse(data);
}

export async function consultarAG06(id: string) {
  return formato.parse(await solicitar(id, "detalle"));
}

export function decidirAG06(id: string, version: string, aprobar: boolean, facturaId?: string) {
  return solicitar(id, aprobar ? "aprobar" : "rechazar", version, facturaId);
}

export function rutaAG06({ id, accion, cuenta, fecha, factura, linea }: {
  id: string; accion: string; cuenta: string; fecha: string; factura?: string | null; linea?: string | null;
}) {
  if (accion === "traspaso_historico" && linea) {
    return "/tesoreria/conciliacion?" + new URLSearchParams({ cuenta, mes: fecha.slice(0, 7), linea, fx: id });
  }
  const params = new URLSearchParams({ ag06: id });
  if (accion === "reasignar" && factura) return "/compras/facturas/" + factura + "?" + params;
  if (accion === "factura_proveedor") return "/compras/buzon?" + params;
  if ((accion === "pago_historico" || accion === "anticipo_proveedor") && linea) {
    params.set("cuenta", cuenta);
    params.set("mes", fecha.slice(0, 7));
    params.set("linea", linea);
    return "/tesoreria/conciliacion?" + params;
  }
  return null;
}
