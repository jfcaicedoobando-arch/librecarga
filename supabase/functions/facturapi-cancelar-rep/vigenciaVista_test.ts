import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { facturaUsd, facturaXml, pagoUsd, repXml } from "../_shared/repFiscal.fixture.ts";
import { SAT_ENDPOINT } from "../_shared/satConsulta.ts";
import { sustituirRep } from "../_shared/sustitucionRep/sustitucion.ts";

const original = pagoUsd.uuid_rep;
const org = pagoUsd.organization_id;
const pago = { ...pagoUsd, ambiente: "live", rep_xml_backup_path: org + "/rep/" + original + ".xml" };
const factura = { ...facturaUsd, total: 116, fecha_emision: "2026-08-01",
  factura_xml_backup_path: org + "/emitidas/" + facturaUsd.uuid_fiscal + ".xml" };
const fuente = { pago, factura, emisor: "pac", conciliado: true, fechaDisputada: false,
  versionBanco: "a".repeat(64), versionFuente: "b".repeat(64), pagosPrevios: 0, numeroPagosPrevios: 0, notasCredito: 0,
  dof: { fecha: pago.fecha_pago, fecha_publicacion_usd: "2026-08-13", usd_mxn: 17, origen: "cron", fuente: "sidof_158" } };

function vista(xml = repXml, uuid = original, confirmar?: string) {
  const db = {
    from: (tabla: string) => ({
      select() { return this; }, eq() { return this; }, is() { return this; }, in() { return this; }, neq() { return this; },
      single: async () => ({ data: tabla === "pagos_factura" ? pago : factura }),
      maybeSingle: async () => ({ data: null }),
    }),
    rpc: (nombre: string) => {
      if (nombre === "mcp_validar_propuesta_rep" && confirmar) return { data: true };
      assertEquals(nombre, "rep_fuente_fiscal");
      return { data: fuente };
    },
    storage: { from: () => ({ download: async (ruta: string) => ({
      data: new Blob([ruta === pago.rep_xml_backup_path ? xml : facturaXml]),
    }) }) },
  };
  const prohibido = () => { throw new Error("No se debe llamar al PAC"); };
  const invoices = { create: prohibido, cancel: prohibido, list: prohibido, retrieve: prohibido };
  return sustituirRep({
    db: db as unknown as Parameters<typeof sustituirRep>[0]["db"], actor: "actor", id: pago.id, org,
    sdk: { apiKey: "simulada", facturapiOrgId: "pac", ambiente: "live", client: { invoices } },
    viaMcp: !!confirmar,
    s: confirmar ? { sustitucion: "timbrar", original: uuid, propuestaMcp: "aprobada", revision: confirmar, confirmar: true }
      : { sustitucion: "vista", original: uuid }, json: (body, status) => Response.json(body, { status }),
  });
}

Deno.test("Vista USD utiliza el REP cotejado. Refrescar el SAT no cambia la revisión ni reserva una sustitución", async () => {
  const llamadas: string[] = [];
  const anterior = globalThis.fetch;
  globalThis.fetch = async (destino, init) => {
    llamadas.push(String(destino) + " " + String(init?.body));
    if (llamadas.length > 1) throw new Error("detalle privado");
    return new Response(`<s:Envelope><s:Body><ConsultaResponse><ConsultaResult>
      <a:CodigoEstatus>S - Comprobante obtenido satisfactoriamente.</a:CodigoEstatus>
      <a:EsCancelable>Cancelable sin aceptación</a:EsCancelable>
      <a:Estado>Vigente</a:Estado><a:EstatusCancelacion/>
    </ConsultaResult></ConsultaResponse></s:Body></s:Envelope>`);
  };
  try {
    assertEquals((await vista(repXml.replace(original, factura.uuid_fiscal))).status, 409);
    assertEquals((await vista(repXml, factura.uuid_fiscal)).status, 409);
    assertEquals(llamadas.length, 0);
    const verificada = await (await vista()).json();
    const siguiente = await (await vista()).json();
    assertEquals(llamadas.length, 2);
    assert(llamadas[0].startsWith(SAT_ENDPOINT + " "));
    assertStringIncludes(llamadas[0], "?re=AAA010101AAA&amp;rr=BBB010101BBB&amp;tt=0.0&amp;id=" + original);
    assertEquals([verificada.fase, verificada.vigenciaSat.original, verificada.vigenciaSat.estado,
      verificada.vigenciaSat.cancelabilidad], ["preparada", original, "Vigente", "Cancelable sin aceptación"]);
    assertEquals(siguiente.vigenciaSat.estado, "No verificable");
    assertEquals(siguiente.vigenciaSat.consultadoEl, null);
    assertEquals(siguiente.revision, verificada.revision);
    assertEquals(siguiente.fiscal, verificada.fiscal);
    // Si el SAT no responde queda bloqueado el timbrado por MCP. La revisión alterada
    // se rechaza antes incluso de la consulta externa.
    assertEquals((await (await vista(repXml, original, "otra")).json()).error, "MCP_REP_VERSION");
    assertEquals(llamadas.length, 2);
    assertEquals((await (await vista(repXml, original, verificada.revision)).json()).error, "MCP_REP_VIGENCIA");
    assertEquals(llamadas.length, 3);
    assert(!/AAA010101AAA|BBB010101BBB|detalle privado|simulada|ConsultaResult/.test(JSON.stringify([verificada, siguiente])));
  } finally {
    globalThis.fetch = anterior;
  }
});
