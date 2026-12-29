import { assertEquals, assertRejects, assertThrows } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { prepararSustitucion, validarSustituto } from "../_shared/documentoSustituto.ts";
import { pasoSustitucion, type Intento, type Pasos } from "../_shared/sustitucionRep/pasosSustitucion.ts";

import { original, nuevo, factura, pago, xml, fuente } from "../_shared/repSustitucion.fixture.ts";
import { pagoUsd, facturaUsd, repXml, evidenciaUsd } from "../_shared/repFiscal.fixture.ts";
import { correspondeAcuseRep } from "../_shared/acuseSustitucionRep.ts";
const propuesta = prepararSustitucion(pago, factura, fuente, "pac");
const remoto = { id: "proveedor-nuevo", uuid: nuevo, external_id: "SUST:1", livemode: false, type: "P", status: "valid",
  total: 0, organization: "pac", folio_number: 22, series: "P" };

Deno.test("dos monedas: mismo pago, relación 04, DR y XML fiscal verificado al centavo", () => {
  assertEquals(propuesta.payload.related_documents, [{ relationship: "04", documents: [original] }]);
  const [doc] = propuesta.payload.complements[0].data[0].related_documents;
  assertEquals([doc.exchange, doc.amount, doc.installment, doc.uuid], [0.0586166649, 1356.45, 1, factura.uuid_fiscal]);
  assertEquals(validarSustituto(propuesta, "SUST:1", remoto, xml), nuevo);
  for (const mal of [xml.replace(original, nuevo), xml.replace('TipoRelacion="04"', 'TipoRelacion="01"'),
    xml.replace("3191.86", "3191.87"), xml.replace("23141.03", "23144.70"), xml.replace("0.0586166649", "0.0586073716")]) {
    assertThrows(() => validarSustituto(propuesta, "SUST:1", remoto, mal));
  }
  assertThrows(() => validarSustituto(propuesta, "SUST:2", remoto, xml));
  assertThrows(() => prepararSustitucion(pago, { ...factura, uuid_fiscal: nuevo }, fuente, "pac"));
  assertThrows(() => prepararSustitucion(pago, factura, fuente.replace("ImpPagado=", "Faltante="), "pac"));
});

const emitido: Intento = { id: "1", revision: "ok", fase: "emitido", sustituto: nuevo, proveedor_nuevo: remoto.id };
function laboratorio(intento: Intento | null = null) {
  const registro: unknown[] = [];
  const p: Pasos = {
    propuesta, intento, revision: "ok",
    reservar: async () => { registro.push("reserva"); return { ...emitido, fase: "emitiendo", sustituto: null, proveedor_nuevo: null }; },
    avanzar: async (i, fase, campos) => { registro.push(fase); return { ...i, ...campos, fase }; },
    original: async () => ({ status: "valid", cancellation_status: "none" }),
    crear: async (_, clave) => { registro.push(clave); return { tipo: "respuesta", remoto }; },
    comprobar: async () => ({ sustituto: nuevo, proveedor_nuevo: remoto.id }),
    recuperar: async () => remoto,
    vigente: async () => true,
    cancelar: async params => { registro.push(params); },
    acuse: async () => "respaldo.xml",
  };
  return { p, registro };
}
const timbrar = { sustitucion: "timbrar", original, revision: "ok", confirmar: true };
const cancelar = { ...timbrar, sustitucion: "cancelar", sustituto: nuevo };
const consultar = { original, sustitucion: "consultar" };

Deno.test("vista sin escritura y dos autorizaciones sin aceptar revisiones o UUID ajenos", async () => {
  const { p, registro } = laboratorio();
  assertEquals((await pasoSustitucion({ original, sustitucion: "vista" }, p)).fase, "preparada");
  for (const s of [cancelar, { ...timbrar, revision: "otra" }, { ...timbrar, original: nuevo }, { ...timbrar, confirmar: false }]) {
    await assertRejects(() => pasoSustitucion(s, p));
  }
  assertEquals(registro, []);
  assertEquals((await pasoSustitucion(timbrar, p)).fase, "emitido");
  assertEquals(registro, ["reserva", "SUST:1", "emitido"]);
  p.intento = emitido;
  await assertRejects(() => pasoSustitucion(timbrar, p));
  await assertRejects(() => pasoSustitucion({ ...cancelar, sustituto: original }, p));
  assertEquals((await pasoSustitucion(cancelar, p)).fase, "cancelando");
  assertEquals(registro.slice(3), ["cancelando", { motive: "01", substitution: remoto.id }]);
});

Deno.test("resultado incierto recuperable por clave sin otro timbrado, rechazo definitivo libera reserva", async () => {
  const { p, registro } = laboratorio();
  p.crear = async () => ({ tipo: "sin_cfdi", estado: "pendiente", datos: { motivo: "respuesta_incierta" }, httpStatus: 503 });
  assertEquals((await pasoSustitucion(timbrar, p)).fase, "emitiendo");
  p.intento = { ...emitido, fase: "emitiendo" };
  assertEquals((await pasoSustitucion(consultar, p)).fase, "emitido");
  assertEquals(registro, ["reserva", "emitido"]);
  p.intento = null;
  p.crear = async () => ({ tipo: "sin_cfdi", estado: "rechazado", datos: { motivo: "rechazo_facturapi" }, httpStatus: 400 });
  assertEquals((await pasoSustitucion(timbrar, p)).fase, "sin_timbre");
});

Deno.test("rechazo, falta de acuse, relación incorrecta y estado incierto nunca promueven el nuevo REP", async () => {
  const { p, registro } = laboratorio({ ...emitido, fase: "cancelando" });
  await assertRejects(() => pasoSustitucion(cancelar, p));
  p.original = async () => ({ cancellation_status: "pending" });
  assertEquals((await pasoSustitucion(consultar, p)).fase, "cancelando");
  p.original = async () => ({ status: "canceled", cancellation_status: "accepted" });
  assertEquals((await pasoSustitucion(consultar, p)).fase, "cancelando");
  p.original = async () => ({ status: "canceled", cancellation_status: "accepted", cancellation: { motive: "01", substitutionUUID: nuevo } });
  p.acuse = async () => null;
  assertEquals((await pasoSustitucion(consultar, p)).fase, "cancelando");
  p.acuse = async () => "acuse.xml";
  assertEquals((await pasoSustitucion(consultar, p)).fase, "finalizada");
  p.original = async () => ({ cancellation_status: "rejected" });
  assertEquals((await pasoSustitucion(consultar, p)).fase, "rechazada");
  assertEquals(registro, ["finalizada", "rechazada"]);
});

Deno.test("un pago no conciliado se puede revisar, sin reservar ni timbrar", async () => {
  const { p, registro } = laboratorio();
  p.propuesta = prepararSustitucion(pagoUsd, facturaUsd, repXml, "pac", { ...evidenciaUsd, conciliado: false });
  assertEquals((await pasoSustitucion({ original, sustitucion: "vista" }, p)).fase, "bloqueada");
  await assertRejects(() => pasoSustitucion(timbrar, p));
  assertEquals(registro, []);
  p.propuesta = prepararSustitucion(pagoUsd, facturaUsd, repXml, "pac", evidenciaUsd);
  assertEquals((await pasoSustitucion(timbrar, p)).fase, "emitido");
  assertEquals(registro, ["reserva", "SUST:1", "emitido"]);
});

Deno.test("tras una caída al cerrar, la consulta sólo recupera el canje pendiente", async () => {
  const { p, registro } = laboratorio(emitido);
  p.propuesta = prepararSustitucion(pagoUsd, facturaUsd, repXml, "pac", evidenciaUsd);
  const avanzar = p.avanzar;
  let falla = true;
  p.avanzar = async (i, fase, campos) => {
    if (fase === "finalizada" && falla) {
      falla = false;
      throw new Error("corte");
    }
    p.intento = await avanzar(i, fase, campos);
    return p.intento;
  };
  p.original = async () => p.intento?.fase === "cancelando" ?
    { status: "canceled", cancellation_status: "accepted", cancellation: { motive: "01", substitutionUUID: nuevo } } :
    { status: "valid", cancellation_status: "none" };
  await assertRejects(() => pasoSustitucion(cancelar, p), Error, "corte");
  await assertRejects(() => pasoSustitucion(cancelar, p));
  await assertRejects(() => pasoSustitucion(timbrar, p));
  assertEquals((await pasoSustitucion(consultar, p)).fase, "finalizada");
  assertEquals((await pasoSustitucion(consultar, p)).fase, "finalizada");
  assertEquals(registro, ["cancelando", { motive: "01", substitution: remoto.id }, "finalizada"]);
});

Deno.test("vencimiento, acuse ajeno, UUID en comentarios o acuse múltiple impiden el cierre", async () => {
  const { p } = laboratorio({ ...emitido, fase: "cancelando" });
  p.original = async () => ({ cancellation_status: "expired" });
  assertEquals((await pasoSustitucion(consultar, p)).fase, "rechazada");
  const folio = "<f:UUID>" + original + "</f:UUID>";
  const acuse = "<Acuse><f:Folios>" + folio + "</f:Folios></Acuse>";
  assertEquals(correspondeAcuseRep(acuse, original), true);
  for (const otro of [acuse.replace(original, nuevo), acuse.replace(folio, "<!--" + folio + "-->"),
    acuse.replace(folio, folio + folio), "<Nota>" + folio + "</Nota>", "<Acuse>" + original + "</Acuse>"]) {
    assertEquals(correspondeAcuseRep(otro, original), false);
  }
});
