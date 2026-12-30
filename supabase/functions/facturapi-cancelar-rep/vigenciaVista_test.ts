import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { validarSustituto } from "../_shared/documentoSustituto.ts";
import { calcularFiscalRep } from "../_shared/fuenteFiscalRep.ts";
import { facturaUsd, facturaXml, pagoUsd, repXml, sustitutoXml } from "../_shared/repFiscal.fixture.ts";
import { nuevo } from "../_shared/repSustitucion.fixture.ts";
import { SAT_ENDPOINT } from "../_shared/satConsulta.ts";
import { sustituirRep } from "../_shared/sustitucionRep/sustitucion.ts";

const original = pagoUsd.uuid_rep;
const org = pagoUsd.organization_id;
const pago = { ...pagoUsd, ambiente: "live" as const, rep_xml_backup_path: org + "/rep/" + original + ".xml" };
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

const reemplazo = { id: "pac-nuevo", uuid: nuevo, type: "P", external_id: "SUST:1", organization: "pac",
  status: "valid", cancellation_status: "none", total: 0, livemode: true, folio_number: 22, series: "P" };
const respaldo = org + "/rep/" + nuevo + ".xml";
type Entrada = Parameters<typeof sustituirRep>[0];

async function tramite() {
  const descargar = async (ruta: string) => new Blob([ruta === pago.rep_xml_backup_path ? repXml
    : ruta === respaldo ? sustitutoXml : facturaXml]);
  const { revision, propuesta, fiscal } = await calcularFiscalRep(pago, factura, "pac", fuente, { descargar });
  assertEquals(validarSustituto(propuesta, "SUST:1", reemplazo, sustitutoXml), nuevo);
  const emitido = { id: "1", fase: "emitido", revision, fiscal, propuesta_mcp: "aprobada", solicitado: null,
    sustituto: nuevo.toLowerCase(), proveedor_nuevo: reemplazo.id, respaldo_nuevo: respaldo, timbrado: "2026-08-15T12:00:00Z" };
  const eventos: unknown[] = [];
  const estado = { intento: { ...emitido } as Record<string, unknown>, pendiente: "", estadoSat: "Vigente", permite: "No cancelable",
    anterior: "none", nuevo: "none", consultas: 0 };
  const db = {
    from: (tabla: string) => ({
      select() { return this; }, eq() { return this; }, is() { return this; }, in() { return this; }, neq() { return this; },
      update(datos: Record<string, unknown>) {
        eventos.push(datos.fase);
        estado.intento = { ...estado.intento, ...datos };
        return this;
      },
      single: async () => ({ data: tabla === "pagos_factura" ? pago : tabla === "facturas" ? factura : estado.intento }),
      maybeSingle: async () => ({ data: estado.intento }),
    }),
    rpc: () => ({ data: fuente }),
    storage: { from: () => ({ download: async (ruta: string) => ({ data: await descargar(ruta) }) }) },
  };
  const prohibido = () => { eventos.push("emisión inesperada"); throw new Error("emisión"); };
  const invoices = {
    create: prohibido, list: prohibido,
    retrieve: async (id: string) => {
      eventos.push(id);
      return id === pago.facturapi_rep_id ? { ...reemplazo, id, uuid: original, cancellation_status: estado.anterior }
        : { ...reemplazo, cancellation_status: estado.nuevo };
    },
    cancel: async (id: string, params: unknown) => {
      eventos.push([id, params]);
      estado.anterior = "pending";
    },
  };
  const sat: typeof fetch = async destino => {
    assertEquals(String(destino), SAT_ENDPOINT);
    estado.consultas++;
    return new Response(`<s:Envelope><s:Body><ConsultaResponse><ConsultaResult>
      <a:CodigoEstatus>S - Comprobante obtenido satisfactoriamente.</a:CodigoEstatus>
      <a:EsCancelable>${estado.permite}</a:EsCancelable><a:Estado>${estado.estadoSat}</a:Estado>
      <a:EstatusCancelacion>${estado.pendiente}</a:EstatusCancelacion>
    </ConsultaResult></ConsultaResponse></s:Body></s:Envelope>`);
  };
  const llamar = (s: Entrada["s"], viaMcp = true) => sustituirRep({
    db: db as unknown as Entrada["db"], actor: "actor", id: pago.id, org, viaMcp,
    sdk: { apiKey: "simulada", facturapiOrgId: "pac", ambiente: "live", client: { invoices } },
    s: { original, revision, ...(viaMcp && { propuestaMcp: "aprobada" }), ...s },
    json: (body, status) => Response.json(body, { status }),
  });
  return { ver: () => llamar({ sustitucion: "vista" }, false), estado, emitido, eventos, llamar, sat };
}

const cancelar = { sustitucion: "cancelar", confirmar: true, sustituto: nuevo };

Deno.test("MCP · No cancelable tras relación 04 permite un solo envío 01 con ambos REP vigentes", async () => {
  const { llamar, eventos, estado, sat } = await tramite();
  const anterior = globalThis.fetch;
  globalThis.fetch = sat;
  try {
    const respuesta = await llamar(cancelar);
    assertEquals((await respuesta.json()).fase, "cancelando");
    assert(estado.intento.solicitado);
    assertEquals(estado.intento.cancelacion_via_mcp, true);
    assertEquals(estado.consultas, 1);
    assertEquals((await llamar(cancelar)).status, 409);
    assertEquals(eventos, ["anterior", "pac-nuevo", "cancelando", ["anterior", { motive: "01", substitution: "pac-nuevo" }], "anterior"]);
  } finally {
    globalThis.fetch = anterior;
  }
});

Deno.test("No cancelable nunca habilita timbrar, cambiar el vínculo ni cancelar sin respaldo y confirmación", async () => {
  const { llamar, ver, estado, emitido, eventos, sat } = await tramite();
  const anterior = globalThis.fetch;
  globalThis.fetch = sat;
  try {
    assertEquals((await (await vista(repXml, original, emitido.revision)).json()).error, "MCP_REP_VIGENCIA");
    for (const cambio of [{ fase: "emitiendo" }, { respaldo_nuevo: null }, { respaldo_nuevo: pago.rep_xml_backup_path },
      { timbrado: null }, { solicitado: emitido.timbrado }, { proveedor_nuevo: pago.facturapi_rep_id },
      { proveedor_nuevo: null }, { sustituto: null }, { sustituto: original }]) {
      estado.intento = { ...emitido, ...cambio };
      assert((await (await ver()).json()).cancelacionPorSustitucion !== true);
      assertEquals((await llamar(cancelar)).status, 409);
    }
    estado.intento = emitido;
    for (const cambio of [{ confirmar: false }, { sustituto: factura.uuid_fiscal }, { propuestaMcp: "otra" }, { revision: "otra" }]) {
      assertEquals((await llamar({ ...cancelar, ...cambio })).status, 409);
    }
    assertEquals(eventos, []);
    estado.anterior = "pending";
    assertEquals((await llamar(cancelar)).status, 409);
    estado.anterior = "none";
    estado.nuevo = "pending";
    assertEquals((await llamar(cancelar)).status, 409);
    assertEquals(eventos, ["anterior", "anterior", "pac-nuevo"]);
  } finally {
    globalThis.fetch = anterior;
  }
});

Deno.test("Facturación · la vista indica la excepción y al confirmar se consulta de nuevo al SAT", async () => {
  const { llamar, ver, estado, eventos, sat } = await tramite();
  const anterior = globalThis.fetch;
  globalThis.fetch = sat;
  try {
    estado.permite = "Cancelable sin aceptación";
    assert((await (await ver()).json()).cancelacionPorSustitucion !== true);
    estado.permite = "No cancelable";
    const v = await (await ver()).json();
    assertEquals(v.vigenciaSat.cancelabilidad, "No cancelable");
    assertEquals(v.cancelacionPorSustitucion, true);
    estado.pendiente = "En proceso";
    for (const viaMcp of [false, true]) {
      const consultas = estado.consultas;
      assertEquals((await llamar({ ...cancelar, sustituto: v.sustituto }, viaMcp)).status, 409);
      assertEquals(estado.consultas, consultas + 1);
    }
    assert((await (await ver()).json()).cancelacionPorSustitucion !== true);
    estado.pendiente = "";
    estado.estadoSat = "Cancelado";
    assertEquals((await llamar(cancelar)).status, 409);
    assertEquals(eventos, []);
    estado.estadoSat = "Vigente";
    const consulta = await llamar({ sustitucion: "consultar" }, false);
    assertEquals((await consulta.json()).cancelacionPorSustitucion, true);
    assertEquals((await (await llamar({ ...cancelar, sustituto: v.sustituto }, false)).json()).fase, "cancelando");
    assertEquals(estado.intento.cancelacion_via_mcp, undefined);
    assertEquals(eventos, ["anterior", "pac-nuevo", "cancelando", ["anterior", { motive: "01", substitution: "pac-nuevo" }], "anterior"]);
  } finally {
    globalThis.fetch = anterior;
  }
});
