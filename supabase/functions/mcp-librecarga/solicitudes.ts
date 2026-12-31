import { z } from "npm:zod@4.6.7";
import type { Lector } from "./lecturas.ts";
import { codigo, fecha, intervalo, linkBanco, linkCobro, paginacion } from "./paginas.ts";
import { enlaceProveedor } from "./proveedor.ts";

const id = z.uuid();
const estado = z.enum(["pendiente","vencida","devuelta","rechazada","registrada","en_tramite","desactualizada"]);
const familia = z.enum(["ordinaria","historica","rep"]);
const fechaHora = z.iso.datetime({ offset: true });
const motivo = z.string().optional().transform(x =>
  x && /^[\p{Letter}\d ,¿?¡!()áéíóú.-]{1,200}$/u.test(x) && !/\w\.\w|https?|instrucci|ignora|ejecuta/i.test(x)
    ? x : undefined);
const solicitud = z.object({
  id, cuenta: id, creada: fechaHora, vence: fechaHora, familia, estado, accion: codigo,
  fecha: fecha.optional(), porVencer: z.boolean(), motivo, acuse: id.optional(),
  factura: id.optional(), linea: id.optional(), pago: id.optional(), original: id.optional(), fase: codigo.optional(),
});
const respuesta = z.object({ ...paginacion, filas: z.array(solicitud) });
function destino(f: z.infer<typeof solicitud>, base: string) {
  if (f.familia === "rep" && f.factura && f.pago && f.original) {
    const url = linkCobro(base, f.factura, f.pago);
    url.searchParams.set("mcpRep", f.id);
    url.searchParams.set("pago", f.pago);
    url.searchParams.set("original", f.original);
    return { url: url.href, lector: "lc_consultar_sustitucion_rep" };
  }
  const link = linkBanco(base, f.cuenta, f.fecha ?? f.creada);
  if (f.familia === "historica" && f.linea) {
    link.searchParams.set("linea", f.linea);
    link.searchParams.set("ag19", f.id);
    return { url: link.href, lector: "lc_estado_deposito_historico" };
  }
  if (f.accion === "traspaso_historico" && f.linea) {
    link.searchParams.set("linea", f.linea);
    link.searchParams.set("fx", f.id);
    return { url: link.href, lector: "lc_estado" };
  }
  const compras = enlaceProveedor({ id: f.id, cuenta: f.cuenta, fecha: f.fecha, resumen: f }, base);
  link.searchParams.set("mcp", f.id);
  return { url: compras?.revision ?? link.href, lector: "lc_estado" };
}

export const solicitudes: Lector = {
  name: "lc_mis_solicitudes",
  description: "Propuestas y acuses propios de esta conexión. Filtro opcional por fecha de creación en Ciudad de México, cuenta, familia y estado. Para decisiones de embarque usa familia operativa, sin cuenta y con acceso de operaciones. El seguimiento no renueva, aprueba ni vuelve a enviar la solicitud.",
  schema: z.strictObject({
    ...intervalo, inicio: fecha.optional(), fin: fecha.optional(), estado: estado.optional(),
    cuenta: id.optional(), familia: familia.or(z.literal("operativa")).optional(), embarque: id.optional(), factura: id.optional(),
  }).refine(p => !!p.inicio === !!p.fin && (p.familia === "operativa" ? !p.cuenta : !p.embarque && !p.factura)),
  salida(r, base) {
    const x = respuesta.parse(r);
    return { ...x, filas: x.filas.map(f => ({ ...f, ...destino(f, base) })) };
  },
};
