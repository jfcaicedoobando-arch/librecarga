import { enlaceAg19 } from "./ag19.ts";
import { z } from "npm:zod@4.6.7";
import { enlaceProveedor } from "./proveedor.ts";
import { enlaceTraspaso } from "./traspaso.ts";
import { enlacesLote } from "./lote.ts";
import { enlacesRep } from "./rep.ts";

const cuenta = z.uuid();
const uuid = z.uuid();
const seguimientoRep = z.object({ documento: uuid, pago: uuid, original: uuid });
const pasosCobertura: Record<string, string> = {
  sin_evidencia: "Incorpora el estado de cuenta del periodo en LibreCarga.",
  recibido: "Coteja las líneas y los saldos del PDF en LibreCarga para verificar el documento.",
  en_revision: "Revisa la apertura, los movimientos y el cierre en LibreCarga. Si el PDF discrepa, usa la revisión de excepción con justificación.",
  retirado: "Revisa el acuse de retiro e incorpora el estado de cuenta vigente en LibreCarga.",
  verificado_parcial: "Incorpora el estado de cuenta de los días faltantes.",
};

export function withLinks(data: Record<string, unknown>, base: string) {
  return enlaceAg19(data, base) ?? enlaceTraspaso(data, base) ?? enlaceProveedor(data, base) ?? enlacesGenerales(data, base);
}

function enlacesGenerales(data: Record<string, unknown>, base: string) {
  if (seguimientoRep.safeParse(data).success) return enlacesRep(data, base);
  if (cuenta.safeParse(data.cuenta).success) data = enlacesReparto(data, base);
  if (Array.isArray(data.documentos))
    return { ...data, documentos: data.documentos.map((d) => enlaceDocumento(d, base)) };
  if (Array.isArray(data.meses)) {
    const meses = data.meses;
    if (Array.isArray(data.filas) && cuenta.safeParse(data.cuenta).success) {
      data = { ...data, filas: data.filas.map((r) => origenLinea(r, base, data.cuenta, r.id)) };
    }
    return {
      ...data,
      meses: meses.map((m) => {
        const key = m.cuenta ?? data.cuenta;
        if (!cuenta.safeParse(key).success) return m;
        const link = new URL("/tesoreria/conciliacion", base);
        link.searchParams.set("cuenta", String(key));
        link.searchParams.set("mes", m.mes);
        const siguientePaso = typeof m.estado === "string" && Object.hasOwn(pasosCobertura, m.estado)
          ? pasosCobertura[m.estado] : undefined;
        return { ...m, origen: link.href, ...(siguientePaso && { siguientePaso }) };
      }),
    };
  }
  if (!cuenta.safeParse(data.cuenta).success) return data;
  if (Array.isArray(data.lotes) || uuid.safeParse(data.lote).success) return enlacesLote(data, base);
  const link = new URL("/tesoreria/conciliacion", base);
  link.searchParams.set("cuenta", String(data.cuenta));
  if (uuid.safeParse(data.statementId).success) {
    link.searchParams.set("mes", String(data.desde).slice(0, 7));
    if (uuid.safeParse(data.linea).success) {
      link.searchParams.set("linea", String(data.linea));
      if (uuid.safeParse(data.factura).success && uuid.safeParse(data.pago).success)
        return {
          ...data,
          origen: link.href,
          cobro: enlaceDocumento({ id: data.factura, pago: data.pago, accion: "cobro" }, base).url,
        };
    }
    if (Array.isArray(data.renglones)) {
      return {
        ...data,
        origen: link.href,
        renglones: data.renglones.map((r) => origenLinea(r, base, data.cuenta, r.source_id)),
      };
    }
    return { ...data, origen: link.href };
  }
  if (!uuid.safeParse(data.id).success) return data;
  link.searchParams.set("mes", String(data.fecha).slice(0, 7));
  link.searchParams.set("mcp", String(data.id));
  return { ...data, revision: link.href };
}

type Row = Record<string, unknown>;
function registro(data: unknown): data is Row {
  return !!data && typeof data === "object" && !Array.isArray(data);
}
function enlacesReparto(data: Row, base: string): Row {
  const partida = (p: unknown) => {
    if (!registro(p) || !Array.isArray(p.documentos)) return p;
    return { ...p, documentos: p.documentos.map((d: unknown) => {
      if (!registro(d) || !uuid.safeParse(d.factura).success || !uuid.safeParse(d.pago).success) return d;
      const { url } = enlaceDocumento({ id: d.factura, pago: d.pago }, base);
      return { ...d, url };
    }) };
  };
  const grupo = (g: Row) => Array.isArray(g.partidas) ? { ...g, partidas: g.partidas.map(partida) } : g;
  const p = data.posibilidades;
  const out = { ...data };
  if (registro(p)) {
    out.posibilidades = {
      ...origenLinea(p, base, data.cuenta, p.linea),
      ...(Array.isArray(p.individuales) && { individuales: p.individuales.map(partida) }),
      ...(Array.isArray(p.aclaraciones) && { aclaraciones: p.aclaraciones.map(partida) }),
      ...(Array.isArray(p.grupos) && { grupos: p.grupos.map(g => registro(g) ? grupo(g) : g) }),
    };
  }
  if (registro(data.resumen)) out.resumen = grupo(data.resumen);
  if (registro(data.acuse) && Array.isArray(data.acuse.vinculos))
    out.acuse = { ...data.acuse, vinculos: data.acuse.vinculos.map(partida) };
  return out;
}
function enlaceDocumento(d: Row, base: string): Row {
  const id = d.documento ?? d.id;
  if (!uuid.safeParse(id).success) return d;
  const path = (d.clase ?? d.accion) === "pago" ? "/compras/facturas/" : "/facturacion/";
  const link = new URL(path + String(id), base);
  if (path === "/facturacion/" && uuid.safeParse(d.pago).success) {
    link.searchParams.set("tab", "cobros");
    link.hash = "cobro-" + String(d.pago);
  }
  return { ...d, url: link.href };
}
function origenLinea(row: Row, base: string, account: unknown, id: unknown) {
  if (!uuid.safeParse(id).success || typeof row.fecha !== "string") return row;
  const link = new URL("/tesoreria/conciliacion", base);
  link.searchParams.set("cuenta", String(account));
  link.searchParams.set("mes", row.fecha.slice(0, 7));
  link.searchParams.set("linea", String(id));
  return {
    ...row,
    origen: link.href,
    ...(Array.isArray(row.historial)
      ? {
          historial: row.historial.map((h) => ({
            ...h,
            ...(Array.isArray(h.documentos)
              ? { documentos: h.documentos.map((d: Row) => enlaceDocumento(d, base)) }
              : {}),
          })),
        }
      : {}),
  };
}
