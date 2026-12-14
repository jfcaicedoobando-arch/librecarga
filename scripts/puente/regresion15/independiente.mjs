import { assert, db, id, j } from "../regresion17/lib.mjs";
const company = "pc_sin_integraciones", pol = id();
const manual = {
  id: pol,
  tipo: "DIARIO",
  ejercicio: 2026,
  periodo: 11,
  fecha: "2026-11-04T12:00:00-06:00",
  concepto: "Revisión de asiento demo",
  reviewStatus: "APROBADA",
};
const rows = [{ id: pol + "_1", accountId: "pc_libre_gasto", cargo: 45, abono: 0 }, {
  id: pol + "_2",
  accountId: "pc_libre_caja",
  cargo: 0,
  abono: 45,
}];
const actual = db(
  "lp",
  `
SELECT set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',(SELECT user_id FROM companies WHERE id='${company}'))::text,true);
SET LOCAL ROLE authenticated;
SELECT upsert_poliza_atomic(p_company_id:='${company}',p_poliza:=${j(manual)},p_movements:=${
    j(rows)
  },p_cfdi_uuids:='{}');
RESET ROLE;
SELECT jsonb_build_object('habilitada',librecarga_enabled,'boveda',(select count(*) from cfdi_documents where company_id=companies.id),'asiento',(select jsonb_build_array(sum(cargo),sum(abono)) from poliza_movements where poliza_id='${pol}'),'propuestas',(select count(*) from lc_proposals where company_id=companies.id),'cambios',(select count(*) from lc_changes where company_id=companies.id),'pdf',(select count(*) from lc_pdf_files where company_id=companies.id)) FROM companies WHERE id='${company}';`,
);
const result = JSON.parse(actual.trim().split("\n").at(-1));
assert.deepEqual(result, {
  habilitada: false,
  asiento: [45, 45],
  boveda: 3,
  cambios: 0,
  propuestas: 0,
  pdf: 0,
});
console.log("Empresa independiente sin actividad de integración");
