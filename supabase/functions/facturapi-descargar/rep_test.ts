import { assert, assertEquals, assertRejects, assertStringIncludes, assertThrows } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import { loadRepXml } from "../_shared/descargarRep.ts";
import { validarXmlRep } from "../_shared/validarXmlRep.ts";
import { nuevo, original } from "../_shared/repSustitucion.fixture.ts";
import { facturaUsd, repXml, sustitutoXml } from "../_shared/repFiscal.fixture.ts";
import { responderRep } from "./rep.ts";

const org = "00000000-0000-0000-0000-000000000001";
const cuenta = "00000000-0000-4000-8000-000000000002";
const pago = "00000000-0000-4000-8000-000000000003";
const tercero = "DD000000-0000-4000-8000-000000000004";
const ruta = (uuid: string) => org + "/rep/" + uuid + ".xml";
const timbrar = (xml: string) => xml
  .replace("<cfdi:Comprobante ", '<cfdi:Comprobante NoCertificado="00001000000111111111" Sello="abc" ')
  .replace("<tfd:TimbreFiscalDigital ", '<tfd:TimbreFiscalDigital Version="1.1" FechaTimbrado="2026-08-14T12:30:00" SelloCFD="abc" SelloSAT="def" NoCertificadoSAT="00001000000122222222" ');
const anterior = timbrar(repXml);
const sustituto = timbrar(sustitutoXml);
const emisor = "AAA010101AAA";
const selector = { org, cuenta, uuid: original };
const solicitud = { tipo: "xml", pago_id: pago, uuid_rep: nuevo.toLowerCase() };
const req = new Request("https://example.invalid", { method: "POST" });
const cambio = {
  organization_id: org, pago_id: pago, original: original.toLowerCase(), sustituto: nuevo.toLowerCase(),
  fase: "emitido", timbrado: "2026-08-14", proveedor_original: "previo", proveedor_nuevo: "siguiente",
  respaldo_original: ruta(original), respaldo_nuevo: ruta(nuevo),
};
const cobro = {
  id: pago, organization_id: org, factura_id: "f", ambiente: "live", cuenta_bancaria_id: cuenta, deleted_at: null,
  estado_rep: "Timbrado", uuid_rep: original, facturapi_rep_id: "previo", rep_xml_backup_path: ruta(original),
};

type Fila = Record<string, unknown>;
function coincide(fila: Fila, campo: string, condicion: string): boolean {
  if (campo === "or") return condicion.slice(1, -1).split(",").some(x => {
    const [clave, ...resto] = x.split(".");
    return coincide(fila, clave, resto.join("."));
  });
  if (campo === "limit" || campo === "select") return true;
  if (condicion.startsWith("in.")) return condicion.slice(4, -1).split(",").includes(String(fila[campo]));
  const [op, valor] = condicion.split(".");
  return op === "ilike" || ["original", "sustituto"].includes(campo)
    ? String(fila[campo]).toUpperCase() === valor.toUpperCase() : String(fila[campo]) === valor;
}

function simular(cambios: Record<string, Fila[]> = {}, archivo: string | null = sustituto) {
  const tablas: Record<string, Fila[]> = {
    pagos_factura: [cobro], pagos_factura_lote: [], sustituciones_rep: [cambio],
    configuracion: [{ organization_id: org, categoria: "empresa", clave: "rfc", "organizations.activo": true, valor: emisor }],
    facturas: [{ ...facturaUsd, id: "f", organization_id: org, ambiente: "live", deleted_at: null }],
    cuentas_bancarias: [{ id: cuenta, organization_id: org, activa: true, deleted_at: null }],
    facturapi_credenciales: [{ organization_id: org, facturapi_org_id: "pac", api_key_live_secret_name: "FACTURAPI_KEY_REP_UNIT" }],
    ...cambios,
  };
  const llamadas: string[] = [];
  const cliente = (rol: string) => createClient("https://bd.invalid", rol, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch(input, init) {
        const url = new URL(String(input));
        assertEquals(init?.method, "GET");
        const tabla = url.pathname.split("/").pop()!;
        llamadas.push(rol + ":" + tabla);
        if (url.pathname.startsWith("/storage/v1/")) {
          assertEquals(rol, "admin");
          assertEquals(url.pathname, "/storage/v1/object/facturas/" + org + "/rep/" + tabla);
          return Promise.resolve(archivo == null
            ? Response.json({ statusCode: "404", message: "no existe" }, { status: 400 }) : new Response(archivo));
        }
        const filas = tablas[tabla].filter(f => [...url.searchParams].every(([campo, valor]) => coincide(f, campo, valor)));
        const uno = new Headers(init?.headers).get("Accept") === "application/vnd.pgrst.object+json";
        return Promise.resolve(Response.json(uno ? filas.length === 1 ? filas[0] : null : filas));
      },
    },
  });
  return { anonClient: cliente("jwt"), adminClient: cliente("admin"), llamadas };
}

const permitir = (o: string, cliente: string | null) => Promise.resolve(o === org && cliente === facturaUsd.cliente_id);
const denegar = () => Promise.resolve(false);

Deno.test("REP exacto | permiso y lectura de factura con JWT antes de consultar historial o Storage", async () => {
  const acceso = simular();
  assertEquals((await responderRep(req, solicitud, acceso, denegar)).status, 403);
  assertEquals(acceso.llamadas, ["jwt:pagos_factura", "jwt:facturas"]);
  for (const cuerpo of [{ ...solicitud, uuid_rep: null }, { ...solicitud, factura_id: pago },
    { ...solicitud, uuid_rep: "no-uuid" }, { ...solicitud, pago_id: undefined }]) {
    assertEquals((await responderRep(req, cuerpo, acceso, permitir)).status, 400);
  }
  assertEquals(acceso.llamadas.length, 2);
  const sinPadre = simular({ facturas: [] });
  assertEquals((await responderRep(req, solicitud, sinPadre, permitir)).status, 409);
  assertEquals(sinPadre.llamadas, acceso.llamadas);
});

Deno.test("REP exacto | XML del sustituto ya timbrado en trámite, descarga privada sin credenciales del PAC", async () => {
  for (const fase of ["emitido", "cancelando", "rechazada"]) {
    const acceso = simular({ sustituciones_rep: [{ ...cambio, fase }] });
    const r = await responderRep(req, solicitud, acceso, permitir);
    assertEquals(r.status, 200);
    assertEquals(r.headers.get("X-REP-UUID"), nuevo);
    assertStringIncludes(r.headers.get("Content-Disposition")!, nuevo + ".xml");
    assertStringIncludes(r.headers.get("Access-Control-Expose-Headers")!, "X-REP-UUID");
    assertStringIncludes(r.headers.get("Cache-Control")!, "no-store");
    assertEquals(await r.text(), sustituto);
    assertEquals(acceso.llamadas, ["jwt:pagos_factura", "jwt:facturas", "admin:sustituciones_rep",
      "admin:configuracion", "admin:" + nuevo + ".xml"]);
  }
});

Deno.test("REP exacto | sin timbre, otro cobro, otra org o ruta ajena nunca regresan el REP actual", async () => {
  for (const falta of [{ fase: "emitiendo" }, { fase: "sin_timbre" }, { timbrado: null }, { pago_id: cuenta },
    { organization_id: cuenta }, { respaldo_nuevo: ruta(original) }, { proveedor_nuevo: "PENDING:claim" },
    { proveedor_original: "otro" }]) {
    const acceso = simular({ sustituciones_rep: [{ ...cambio, ...falta }] }, anterior);
    const r = await responderRep(req, solicitud, acceso, permitir);
    assertEquals(r.status, 409);
    assert(!acceso.llamadas.some(s => s.endsWith(".xml") || s.includes("credenciales")));
  }
});

Deno.test("MCP | identifica tanto el original inicial como el UUID intermedio de una cadena finalizada", async () => {
  const cierre = { ...cambio, fase: "finalizada" };
  const tablas = {
    pagos_factura: [{ ...cobro, uuid_rep: tercero, facturapi_rep_id: "ultimo", rep_xml_backup_path: ruta(tercero),
      rep_cancelado_uuid: nuevo, rep_cancelado_facturapi_id: "siguiente" }],
    sustituciones_rep: [cierre, { ...cierre, original: nuevo.toLowerCase(), proveedor_original: "siguiente",
      respaldo_original: ruta(nuevo), sustituto: tercero.toLowerCase(), proveedor_nuevo: "ultimo", respaldo_nuevo: ruta(tercero) }],
  };
  for (const [uuid, xml] of [[original, anterior], [nuevo, sustituto]]) {
    const acceso = simular(tablas, xml);
    assertEquals(await loadRepXml(acceso.adminClient, { ...selector, uuid: uuid.toLowerCase() }), xml);
    assertEquals(acceso.llamadas.at(-1), "admin:" + uuid + ".xml");
  }
});

Deno.test("MCP | exige cuenta activa, organización, ambiente live, factura y lote del cobro", async () => {
  const casos: Record<string, Fila[]>[] = [{ cuentas_bancarias: [] }, { facturas: [] }, { configuracion: [] },
    ...[{ ambiente: "sandbox" }, { cuenta_bancaria_id: org }, { organization_id: cuenta }, { deleted_at: "hoy" },
      { cuenta_bancaria_id: null }, { lote_id: "sin_lote" }].map(mal => ({ pagos_factura: [{ ...cobro, ...mal }] })),
    { pagos_factura: [cobro, { ...cobro, id: cuenta }] }];
  for (const cambios of casos) {
    const acceso = simular(cambios, anterior);
    await assertRejects(() => loadRepXml(acceso.adminClient, selector), Error, "REP_XML_NO_DISPONIBLE");
    assert(!acceso.llamadas.some(s => s.endsWith(".xml") || s.includes("credenciales")));
  }
  const heredada = simular({
    pagos_factura: [{ ...cobro, lote_id: "l", cuenta_bancaria_id: null }],
    pagos_factura_lote: [{ id: "l", organization_id: org, cuenta_bancaria_id: cuenta, deleted_at: null }],
  }, anterior);
  assertEquals(await loadRepXml(heredada.adminClient, selector), anterior);
});

Deno.test("REP | rechaza XML incongruente, ambiguo, mal formado o de prueba", () => {
  const esperado = { ambiente: "live" as const, emisor, receptor: facturaUsd.rfc_cliente, factura: facturaUsd.uuid_fiscal,
    uuid: nuevo, sustituye: original };
  validarXmlRep(sustituto, esperado);
  for (const [buscar, valor] of [[nuevo, tercero], [original, tercero], [emisor, "otro"], [facturaUsd.rfc_cliente, "otro"],
    [facturaUsd.uuid_fiscal, "otra"], ['TipoDeComprobante="P"', 'TipoDeComprobante="I"'], ['SelloCFD="abc"', 'SelloCFD="otro"'],
    ["<tfd:TimbreFiscalDigital ", '<tfd:TimbreFiscalDigital xmlns:tfd="urn:x"/><tfd:TimbreFiscalDigital '],
    ["/TimbreFiscalDigital", "/otro"], ["</cfdi:Comprobante>", ""], ["PRUEBA", "SIN VALOR FISCAL"],
    ['NoCertificadoSAT="0000', 'NoCertificadoSAT="3000'], ["<cfdi:Comprobante", "<!DOCTYPE X><cfdi:Comprobante"]]) {
    assertThrows(() => validarXmlRep(sustituto.replace(buscar, valor), esperado), Error, "REP_XML_INVALIDO");
  }
});

Deno.test("MCP | un respaldo inválido o de más de 1 MiB se rechaza sin solicitar otro al PAC", async () => {
  for (const malo of [sustituto, anterior.padEnd(1024 * 1024 + 1)]) {
    const acceso = simular({}, malo);
    await assertRejects(() => loadRepXml(acceso.adminClient, selector), Error, "REP_XML_NO_DISPONIBLE");
    assert(!acceso.llamadas.includes("admin:facturapi_credenciales"));
  }
});

Deno.test("REP | respaldo ausente, PDF verificado por UUID y errores remotos sin detalle sensible", async () => {
  const originalFetch = globalThis.fetch;
  const clave = "FACTURAPI_KEY_REP_UNIT";
  const valor = Deno.env.get(clave);
  const peticiones: string[] = [];
  let remoto = nuevo;
  const acceso = simular({}, null);
  try {
    Deno.env.set(clave, "ficticia");
    globalThis.fetch = (input, opciones) => {
      const { pathname, host } = new URL(String(input));
      assertEquals(host, "www.facturapi.io");
      assertEquals(opciones?.redirect, "error");
      peticiones.push(pathname);
      if (pathname.endsWith("/xml")) return Promise.resolve(new Response(sustituto));
      if (pathname.endsWith("/pdf")) return Promise.resolve(new Response("%PDF-1.4"));
      return Promise.resolve(Response.json({ id: "siguiente", uuid: remoto, organization: "pac", livemode: true, type: "P" }));
    };
    assertEquals(await loadRepXml(acceso.adminClient, { ...selector, uuid: nuevo }), sustituto);
    const pdf = { ...solicitud, tipo: "pdf" };
    assertEquals(await (await responderRep(req, pdf, acceso, permitir)).text(), "%PDF-1.4");
    remoto = original;
    assertEquals((await responderRep(req, pdf, acceso, permitir)).status, 409);
    const base = "/v2/invoices/siguiente";
    assertEquals(peticiones, [base + "/xml", base, base + "/pdf", base]);
    globalThis.fetch = () => Promise.resolve(new Response("información interna", { status: 502 }));
    const fallo = await responderRep(req, solicitud, acceso, permitir);
    assertEquals(fallo.status, 409);
    assert(!(await fallo.text()).includes("interna"));
  } finally {
    globalThis.fetch = originalFetch;
    if (valor === undefined) Deno.env.delete(clave);
    else Deno.env.set(clave, valor);
  }
});
