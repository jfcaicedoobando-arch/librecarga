import { deepStrictEqual as igual, rejects, throws } from "node:assert/strict";
import { expediente, leerSolicitud, ErrorAgrupado } from "./contrato.ts";
import { escenario, factura1, factura2, movimiento, nota, rep, xmls } from "./cartera.fixture.ts";
import { procesarAgrupado } from "./flujo.ts";
import { comprobarPrevios } from "./proveedor.ts";

const vista = leerSolicitud({ movimiento, paso: "previsualizar", xmls });
const consulta = leerSolicitud({ movimiento, paso: "consultar" });
const confirmar = (revision: string) => leerSolicitud({
  movimiento, paso: "timbrar", revision, autorizacion: "TIMBRAR REP AGRUPADO", sinPrevios: true, xmls,
});
async function revisar(e: ReturnType<typeof escenario>) {
  const r = await procesarAgrupado(e.io, vista);
  if (!("revision" in r)) throw new Error("Falta revisión");
  return confirmar(r.revision);
}

Deno.test("Cartera externa · un SPEI, dos UUID, una nota y un solo pago, aunque coincidan las dos decisiones", async () => {
  const e = escenario();
  const instruccion = await revisar(e);
  igual(e.creados.length, 0);
  igual(e.abono.estado, "disponible");
  const otra = leerSolicitud({ movimiento, paso: "previsualizar", documentos: [factura1, factura2, nota] });
  igual(await procesarAgrupado(e.io, otra), await procesarAgrupado(e.io, vista));
  await Promise.all([procesarAgrupado(e.io, instruccion), procesarAgrupado(e.io, instruccion)]);
  const fin = await procesarAgrupado(e.io, consulta);
  igual(fin.estado, "aplicado");
  igual(fin.rep, rep);
  igual(fin.resumen?.facturas.map(x => [x.folio, x.original, x.credito, x.aplicado, x.saldo]), [
    ["848", 28420, 0, 28420, 0], ["957", 47560, 12760, 34800, 0],
  ]);
  igual(await procesarAgrupado(e.io, instruccion), fin);
  igual([e.creados.length, e.simulacion.aplicaciones, e.creados[0].complements.length], [1, 1, 1]);
  const { data } = e.creados[0].complements[0];
  igual([data.length, data[0].currency, data[0].payment_form, data[0].date], [1, "MXN", "03", "2026-12-07T12:00:00-06:00"]);
  igual(data[0].related_documents.map(d => [d.uuid, d.last_balance, d.amount, d.taxes[0].base]), [
    [factura1.toUpperCase(), 28420, 28420, 24500], [factura2.toUpperCase(), 34800, 34800, 30000],
  ]);
  igual(e.consultas.slice(-4).sort((a, b) => a - b), [0, 12760, 28420, 47560]);
});

Deno.test("Hora del CEP · valida segundos, exige la misma hora revisada y coteja el timbre al recuperar", async () => {
  const e = escenario();
  const horaPago = "09:42:13";
  for (const hora of ["", "9:42:13", "09:42", "24:00:00", "09:60:01", "09:42:60", "09:42:13Z", "09:42:13.123"]) {
    throws(() => leerSolicitud({ ...vista, horaPago: hora }), ErrorAgrupado);
  }
  const guardar = e.io.guardar;
  // Postgres jsonb no garantiza el orden de las claves. El motor tipa cada respuesta del RPC.
  e.io.guardar = async (paso, datos) => {
    const r = await guardar(paso, datos);
    if (!r.resumen) return expediente.parse(r);
    const { notas, ...resto } = r.resumen;
    return expediente.parse({ ...r, resumen: { notas, ...resto } });
  };
  const previa = await procesarAgrupado(e.io, leerSolicitud({ ...vista, horaPago }));
  if (!("revision" in previa)) throw new Error("Falta revisión");
  igual(previa.horaPago, horaPago);
  const orden = confirmar(previa.revision);
  for (const otra of [undefined, "09:42:14"]) {
    await rejects(procesarAgrupado(e.io, leerSolicitud({ ...orden, horaPago: otra })),
      (err: ErrorAgrupado) => err.codigo === "REVISION");
  }
  igual([e.abono.estado, e.creados.length], ["disponible", 0]);
  const emision = leerSolicitud({ ...orden, horaPago });
  // El PAC devuelve mediodía en vez de la hora autorizada. No aplicar ni reemitir.
  await rejects(procesarAgrupado(e.io, emision), ErrorAgrupado);
  igual(e.creados[0].complements[0].data[0].date, "2026-12-07T09:42:13-06:00");
  await rejects(procesarAgrupado(e.io, consulta), ErrorAgrupado);
  igual([e.creados.length, e.simulacion.aplicaciones], [1, 0]);
  e.simulacion.cambio = x => x.replace("T12:00:00", "T" + horaPago);
  igual((await procesarAgrupado(e.io, consulta)).estado, "aplicado");
  igual([e.creados.length, e.simulacion.aplicaciones], [1, 1]);
});

Deno.test("PAC sin respuesta · segunda decisión no emite y consultar recupera el original", async () => {
  const e = escenario();
  e.simulacion.perder = true;
  const s = await revisar(e);
  await rejects(procesarAgrupado(e.io, s), ErrorAgrupado);
  igual((await procesarAgrupado(e.io, s)).estado, "reservado");
  igual(e.simulacion.aplicaciones, 0);
  igual((await procesarAgrupado(e.io, consulta)).estado, "aplicado");
  igual([e.creados.length, e.simulacion.aplicaciones], [1, 1]);
});

Deno.test("El SAT tarda en reconocer el REP · conserva el timbre y aplica sólo al confirmar su vigencia", async () => {
  const e = escenario();
  const vigente = e.io.vigente;
  e.io.vigente = c => c.total === 0 ? Promise.reject(new Error("SAT pendiente")) : vigente(c);
  const s = await revisar(e);
  await rejects(procesarAgrupado(e.io, s), (x: ErrorAgrupado) => x.codigo === "PENDIENTE");
  igual((await procesarAgrupado(e.io, s)).estado, "emitido");
  igual([e.creados.length, e.simulacion.aplicaciones], [1, 0]);
  e.io.vigente = vigente;
  igual((await procesarAgrupado(e.io, consulta)).estado, "aplicado");
  igual([e.creados.length, e.simulacion.aplicaciones], [1, 1]);
});

Deno.test("Rechaza XML repetido, de otra empresa, con retenciones, NC errónea o faltante y diferencias de centavos", async () => {
  const [a, b, n] = xmls;
  for (const documentos of [[a, a, n], [a, b], [a, b, n, n], [a, b, n.replace(factura2, rep)],
    [a, b, n.replace("2026-11-30", "2026-12-08")], [a, b.replace('Folio="957"', 'Serie="F" Folio="957"'), n],
    [a.replace("AAA010101AAA", "XXX010101XXX"), b, n], [a, b.replace("BBB010101BBB", "CCC010101CCC"), n],
    [a, b.replace("47560", "47560.01"), n], [a, b.replace("PPD", "PUE"), n], ["<!DOCTYPE doc>" + a, b, n],
    [a, b.replace("<c:Traslados>", "<c:Retenciones/><c:Traslados>"), n]]) {
    const e = escenario();
    await rejects(procesarAgrupado(e.io, leerSolicitud({ movimiento, paso: "previsualizar", xmls: documentos })));
    igual(e.abono.estado, "disponible");
  }
  const e = escenario();
  e.abono.importe -= 0.01;
  await rejects(procesarAgrupado(e.io, vista));
});

Deno.test("Exige autorización, ausencia de antecedentes y la misma versión del abono y del emisor", async () => {
  const e = escenario();
  const s = await revisar(e);
  for (const delta of [{ actor: rep }, { org: nota }, { sinPrevios: false }, { autorizacion: "" }, { paso: "consultar" }]) {
    throws(() => leerSolicitud({ ...s, ...delta }), ErrorAgrupado);
  }
  e.abono.version = "v2";
  await rejects(procesarAgrupado(e.io, s), ErrorAgrupado);
  e.abono.version = "v1";
  e.pac.identidad = "otra";
  await rejects(procesarAgrupado(e.io, s), ErrorAgrupado);
  e.pac.identidad = "organizacion";
  e.simulacion.vigencia = false;
  await rejects(procesarAgrupado(e.io, s));
  igual([e.creados.length, e.abono.estado], [0, "disponible"]);
});

Deno.test("No aplica el REP con desglose, fecha, moneda, saldo o impuestos incompatibles", async () => {
  for (const [texto, cambio] of [[factura2, factura1], ["2026-12-07", "2026-12-08"], ["34800", "34799"],
    ["MXN", "USD"], ["8720", "8721"], ['Insoluto="0.00"', 'Insoluto="1.00"'], ["30000", "29999"]]) {
    const e = escenario();
    e.simulacion.cambio = x => x.replace(texto, cambio);
    await rejects(procesarAgrupado(e.io, await revisar(e)), ErrorAgrupado);
    igual([e.simulacion.aplicaciones, e.abono.estado], [0, "emitido"]);
    e.simulacion.cambio = x => x;
    igual((await procesarAgrupado(e.io, consulta)).estado, "aplicado");
    igual(e.creados.length, 1);
  }
});

Deno.test("Facturapi · acepta la página cero sólo como primera respuesta vacía completa", async () => {
  const e = escenario();
  const vacia = { data: [], page: 0, total_results: 0, total_pages: 0 };
  const sinDetalle = async () => { throw new Error("No hay documentos que recuperar"); };
  e.pac.comprobarPrevios = s => comprobarPrevios({ list: async () => vacia, retrieve: sinDetalle }, s);
  const { resumen, estado } = await procesarAgrupado(e.io, vista);
  if (!resumen) throw new Error("Falta desglose");
  igual([estado, e.abono.estado, e.creados.length, e.simulacion.aplicaciones], ["previsualizado", "disponible", 0, 0]);
  const buscar = (cambios: Record<string, unknown>) => comprobarPrevios({
    list: async () => ({ ...vacia, ...cambios }),
    retrieve: sinDetalle,
  }, resumen);
  await buscar({ page: 1, totals_are_capped: false, next_cursor: null });
  for (const cambio of [
    { page: 2 }, { page: undefined }, { total_pages: 1 }, { total_pages: undefined },
    { total_results: 1 }, { total_results: undefined }, { data: [{}] },
    { totals_are_capped: true }, { next_cursor: "sigue" }, { previous_cursor: "anterior" },
    { page: 1, next_cursor: "sigue" }, { page: 1, totals_are_capped: true },
  ]) {
    await rejects(buscar(cambio), (e: ErrorAgrupado) => e.codigo === "PROVEEDOR");
  }
});

Deno.test("Lee todas las páginas del PAC y bloquea UUID ya pagados o búsquedas incompletas", async () => {
  const e = escenario();
  const r = await procesarAgrupado(e.io, vista);
  if (!r.resumen) throw new Error("Falta desglose");
  const lista = [rep, factura1].map((uuid, i) => ({ id: "pac" + i, type: "P", livemode: true,
    complements: [{ type: "pago", data: [{ related_documents: [{ uuid }] }] }] }));
  const primera = { data: [lista[0]], page: 1, total_pages: 1, total_results: 1 };
  await comprobarPrevios({ list: async () => primera, retrieve: async () => ({}) }, r.resumen);
  for (const cambio of [{ page: 0 }, { totals_are_capped: true }, { next_cursor: "sigue" }]) {
    await rejects(comprobarPrevios({ list: async () => ({ ...primera, ...cambio }),
      retrieve: async () => ({}) }, r.resumen), (e: ErrorAgrupado) => e.codigo === "PROVEEDOR");
  }
  let i = 0;
  await rejects(comprobarPrevios({ list: async () => ({ data: [lista[i++]], page: i, total_pages: 2, total_results: 2 }),
    retrieve: async () => ({}) }, r.resumen), (e: ErrorAgrupado) => e.codigo === "DUPLICADO");
  igual(i, 2);
  await rejects(comprobarPrevios({ list: async () => ({ data: [] }), retrieve: async () => ({}) }, r.resumen));
});
