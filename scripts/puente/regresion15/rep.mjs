import { assert, co, event, id } from "../regresion17/lib.mjs";
import { repCandidates } from "../../../../LibrePaq/src/lib/librecarga/servicio.ts";
import { createClient } from "@supabase/supabase-js";
import { address } from "../local-fixtures.mjs";
import { jwt } from "../local-config.mjs";
import { documentMovements } from "../../../../LibrePaq/src/lib/librecarga/documentos.ts";
const invoice = id().toUpperCase(), uuid = id().toUpperCase();
const sample = {
  uuid,
  fecha: "2026-11-27",
  total: 0,
  moneda: "XXX",
  tipo_comprobante: "P",
  direction: "RECIBIDO",
  status_sat: "CANCELADO",
  company_id: co,
  poliza_id: null,
  uuid_relacionado: invoice,
  related_docs: [],
};
const valid = { ...sample, uuid: id().toUpperCase(), status_sat: "VIGENTE" };
const capture = {};
const mock = createClient(address("lp"), jwt("anon"), {
  auth: { persistSession: false },
  global: {
    fetch: async (url) => {
      const u = new URL(url);
      capture.check = u.searchParams.get("status_sat");
      const rows = [sample, valid].filter((doc) => !capture.check || capture.check === "eq." + doc.status_sat);
      return new Response(JSON.stringify(rows), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    },
  },
});
const candidates = await repCandidates(co, invoice, mock);
const companyRfc = "PCO010101AA1";
let diag;
try {
  documentMovements(event("rep", "supplier:" + id(), { relatedUuid: invoice }), {
    companyRfc,
    cfdi: {
      companyId: co,
      direction: sample.direction,
      receptorRfc: companyRfc,
      tipoComprobante: "P",
      statusSat: sample.status_sat,
      uuid,
    },
  });
} catch (err) {
  diag = err.message;
}
assert.equal(capture.check, "eq.VIGENTE");
assert.deepEqual(candidates, [{ uuid: valid.uuid, date: valid.fecha, amount: 0, currency: valid.moneda }]);
assert.match(diag, /cancelado/);
console.log("AF-14");
