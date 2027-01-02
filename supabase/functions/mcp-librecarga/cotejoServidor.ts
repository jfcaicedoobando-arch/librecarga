import { z } from "npm:zod@4.6.7";
import { request, type SupabaseClient } from "../_shared/librepaqCliente.ts";
import type { Invoke } from "./handler.ts";
import { cotejo, cuentaDestino, enLibro, recibido, corteRemoto } from "./cotejo.ts";
import { cantidad, fecha } from "./paginas.ts";

// La delegación pertenece a un acceso concreto. Una renovación no hereda la clave.
// El servidor sólo admite lecturas del catálogo tipado. Nunca se reenvía el Bearer de LibreCarga.
type Metodo = "lp_control_periodo" | "lp_estado_recepcion" | "lp_conciliacion_libro" | "lp_consultar_cfdi";
type Args = Record<string,unknown>;
type Leer = (nombre: Metodo, args: Args) => Promise<unknown>;
const alcance = z.object({
  // Las organizaciones históricas de PostgreSQL pueden carecer de versión y variante RFC.
  acceso: z.uuid(), org: z.guid(), company: z.string().min(1), cutoff: fecha, revision: cantidad,
});
type Alcance = z.infer<typeof alcance>;
const delegacion = alcance.pick({ acceso:true, org:true, company:true }).extend({
  token: z.string().regex(/^lp_mcp_[a-f0-9]{64}$/),
});
export function clienteCotejo(a: Alcance): Leer {
  const base = Deno.env.get("LIBREPAQ_URL") ?? "";
  if (!/^(?:https:\/\/[a-z0-9]+\.supabase\.co|http:\/\/127\.0\.0\.1:\d+)\/functions\/v1\/librecarga\/?$/.test(base)) {
    throw Error("MCP_ACCESO");
  }
  const lista = z.array(delegacion).parse(JSON.parse(Deno.env.get("LC_MCP_LP_LECTURA") ?? "[]"));
  const autorizadas = lista.filter(x=>x.acceso===a.acceso && x.org===a.org && x.company===a.company);
  if (autorizadas.length!==1) throw Error("MCP_ACCESO");
  const endpoint = new URL("/functions/v1/mcp-librepaq",base);
  const signal = AbortSignal.timeout(10000);
  let id = 0;
  return async (name,args) => {
    if (++id > 24) throw Error("MCP_RANGO");
    const response = await fetch(endpoint,{
      method:"POST",redirect:"error",signal,
      headers: { Authorization:"Bearer "+autorizadas[0].token, "Content-Type":"application/json",
        Accept:"application/json, text/event-stream", "MCP-Protocol-Version":"2025-11-25" },
      body: JSON.stringify({jsonrpc:"2.0",id,method:"tools/call",params:{ name,arguments:args }}),
    });
    if (!response.ok) throw Error("MCP_ACCESO");
    const r = await response.json();
    if (r.id!==id || r.result?.isError || !r.result?.structuredContent) throw Error("MCP_ACCESO");
    return r.result.structuredContent;
  };
}

const bandeja = z.object({ events: z.array(recibido), nextOffset:cantidad.nullable() });
async function eventos(leer: Leer, p: Args) {
  const resultado = new Map<string,z.infer<typeof recibido>>();
  const inicio = fecha.parse(p.inicio), fin = fecha.parse(p.fin);
  const desde = new Date(inicio.slice(0,7)+"-01");
  while (desde.toISOString().slice(0,10)<=fin) {
    const periodo = {year:desde.getUTCFullYear(),month:desde.getUTCMonth()+1};
    let offset: number | null = 0;
    do {
      const args: Args = {...periodo,offset,eventId:p.evento};
      const bloque = bandeja.parse(await leer("lp_estado_recepcion",args));
      for (const e of bloque.events) {
        if (e.effectiveDate>=inicio && e.effectiveDate<=fin) resultado.set(e.eventId+":"+e.version,e);
      }
      if (bloque.nextOffset!==null && bloque.nextOffset<=offset) throw Error("MCP_VERSION");
      offset=bloque.nextOffset;
    } while (offset!==null);
    desde.setUTCMonth(desde.getUTCMonth()+1);
  }
  return [...resultado.values()];
}

const avance = z.object({
  company:z.string(), book:z.object({kind:z.string(),id:z.uuid().optional(),revision:cantidad.optional()}),
  documents:z.array(cuentaDestino),
});
const detalle = avance.omit({documents:true}).extend({
  support:z.string(), bankId:z.uuid(), statementId:z.uuid(),version:cantidad,receiptMatches:z.literal(true),
  nextCursor:z.string().nullable(), lines:z.array(enLibro),
});
type Control = z.infer<typeof avance>;
function verificarDetalle(r: z.infer<typeof detalle>, control: Control, banco: unknown, d: Control["documents"][number]) {
  if (r.company!==control.company || r.bankId!==banco || r.statementId!==d.statementId ||
      r.version!==d.version || r.support!==d.support || JSON.stringify(r.book)!==JSON.stringify(control.book)) {
    throw Error("MCP_VERSION");
  }
}

async function bancos(leer: Leer, p: Args, control: Control, fuentes: unknown) {
  const originales = z.object({documentos:z.array(z.object({statementId:z.uuid(),version:cantidad,huella:z.string()}))}).parse(fuentes);
  const documentos = [];
  for (const d of control.documents) {
    const fuente = originales.documentos.find(f=>f.statementId===d.statementId);
    if (!fuente || d.bankId!==p.bankId) continue;
    const lines: z.infer<typeof enLibro>[] = [];
    if (d.receiptMatches && d.hasMapping && d.documentStatus==="verified" &&
        d.version===fuente.version && d.support===fuente.huella) {
      let cursor: string | null = null;
      do {
        const args: Args = {year:p.year,book:p.book,bookId:p.bookId,statementId:d.statementId,version:d.version,
          cursor:cursor ?? undefined};
        const r = detalle.parse(await leer("lp_conciliacion_libro",args));
        verificarDetalle(r,control,p.bankId,d);
        lines.push(...r.lines);
        cursor=r.nextCursor;
      } while (cursor);
    }
    documentos.push({...d,lines});
  }
  return documentos;
}

async function saldos(db: SupabaseClient, a: Alcance, period: string) {
  const {data:link,error} = await db.from("lp_connections")
    .select("org,company,cutoff,rfc,credential,modified_at,state,revision,suspended,remote_suspended,last_success_at,cursor_seq")
    .eq("org",a.org).eq("company",a.company).eq("revision",a.revision).single();
  if (error || !link || link.cutoff!==a.cutoff || link.suspended || link.remote_suspended) throw Error("MCP_ACCESO");
  // La ausencia de origin es obligatoria. Sólo lee el cierre, incluso con la cola pausada.
  const d = corteRemoto.parse(await request(link,"reconciliation",{ period, monthly:true }));
  if (d.period!==period || d.cutoff!==a.cutoff) throw Error("MCP_VERSION");
  return d;
}

async function destino(db: SupabaseClient, data: Args) {
  const a = alcance.parse(data.interno);
  const p = cotejo.schema.parse(data.consulta);
  const leer = clienteCotejo(a);
  const [year,month] = String(p.mes ?? p.inicio ?? p.fecha).split("-").map(Number);
  const args = { year,month,bankId:p.cuenta, book:p.libro==="reconstruido" ? "reconstructed" : "traditional",bookId:p.idLibro };
  const revisar = async () => {
    const r = avance.parse(await leer("lp_control_periodo",args));
    if (r.company!==a.company || r.book.kind!==args.book || r.book.id!==p.idLibro) throw Error("MCP_ACCESO");
    return r;
  };
  const antes = await revisar();
  const datos = p.vista==="eventos" ? await eventos(leer,p)
    : p.vista==="banco" ? await bancos(leer,args,antes,data.resumen)
    : await saldos(db,a,fecha.parse(p.fecha));
  if (JSON.stringify(antes)!==JSON.stringify(await revisar())) throw Error("MCP_VERSION");
  return datos;
}

export function conCotejo(invoke: Invoke, db: SupabaseClient): Invoke {
  return async (digest,action,args) => {
    const r = await invoke(digest,action,args);
    if (action!=="lectura" || args.nombre!==cotejo.name || !r.data || r.data.error || r.error) return r;
    if (!r.data.suspendido && ["paused","active"].includes(String(r.data.estado))) {
      try { r.data.destino = await destino(db,r.data); }
      catch { /* Se informa el alcance parcial sin exponer errores o contenido remoto. */ }
    }
    delete r.data.interno;
    return r;
  };
}
