// LOG-01. Los importes por cuenta del cliente afectan la cartera, no el ingreso.
import assert from "node:assert/strict";
import { getSource } from "../../../supabase/functions/librepaq-sync/sources.ts";
import { buildLibreCargaProposal as build } from "../../../../LibrePaq/src/lib/librecarga/propuesta.ts";
import { parseFiscalSource } from "../../../../LibrePaq/src/lib/librecarga/servicio.ts";
import {
  authorization,
  catalog,
  company,
  db,
  guard,
  literal,
  newInvoice,
  org,
  template,
} from "../regresion19/ventas/lab.mjs";

const third = {
  companyId: company,
  id: "qa_dta",
  code: "110-01-355",
  name: "Pagos por cuenta cliente",
  type: "ACTIVO",
  nature: "DEUDORA",
  currency: "MXN",
  isAffectable: true,
};
const entity = { id: company, rfc: "PCO010101AA1" };
const line = (label, value) =>
  `<cfdi:Concepto ClaveProdServ="01010101" Cantidad="1" ValorUnitario="${value}" Descripcion="${label}" Importe="${value}"/>`;
for (const [own, iva] of [[50, 0], [50, 8], [0.01, 0], [0.06, 0.01]]) {
  const source = crypto.randomUUID(), uuid = crypto.randomUUID().toUpperCase();
  const raw = JSON.parse(
    db(
      "lc",
      `${
        newInvoice(source, uuid, "PPD", "CUS-DTA", iva, own).replace(
          "d.value,\u0027MXN\u0027,\u0027gravado_16\u0027",
          "d.value,\u0027MXN\u0027,case when d.name=\u0027CUS-DTA\u0027 then \u0027no_objeto\u0027 else \u0027gravado_16\u0027 end",
        )
      }
    SELECT json_build_object('doc',lp_source('${org}','sale','${source}','2026-11-01'),
      'balances',lp_balances('${org}','2026-11-10'))`,
    ),
  );
  const xml = template.replace("FC112233-0000-4000-8000-000000000724", uuid).replace("PC724", "VTA911")
    .replace('Total="116"', 'Total="' + (100 + iva) + '"').replace(
      /<cfdi:Impuestos .*<\/cfdi:Impuestos>/,
      iva
        ? `<cfdi:Impuestos TotalImpuestosTrasladados="${iva}"><cfdi:Traslados><cfdi:Traslado Base="${own}" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="${iva}"/></cfdi:Traslados></cfdi:Impuestos>`
        : "",
    )
    .replace(/<cfdi:Concepto .*?\/>/, line("CUS-DTA", 100 - own) + (own ? line("Flete", own) : ""));
  const data = await getSource(
    {
      rpc: async () => ({ data: raw.doc }),
      storage: { from: () => ({ download: async () => ({ data: new Blob([xml]) }) }) },
    },
    org,
    "sale",
    source,
    "2026-11-01",
  );
  assert.equal(data.xml, xml);

  const p = { id: crypto.randomUUID(), company_id: company, kind: "sale", source, data, status: "pending" };
  const { row, document } = parseFiscalSource(entity, p);
  const plan = build(p, {
    accounts: [...catalog.accounts, third],
    mappings: [...catalog.mappings, { company_id: company, key: "role:third_party", account_id: third.id }],
    companyId: company,
    companyRfc: entity.rfc,
    parties: [],
    segments: [{ id: "pc_ui_e2e_mar", companyId: company, isActive: true }],
    documents: [],
    options: { date: data.date },
    locked: false,
    cfdi: document,
    insertCfdi: row,
  });
  const rows = plan.movements.map((m) => [m.accountId, m.cargo - m.abono]);
  assert.equal(rows.find(([id]) => id === "qa_dta")[1], -(100 - own));
  assert.equal(rows.find(([id]) => id === "pc_cta_venta")[1], -own);
  assert.equal(raw.balances.revenue, 100 + own);
  assert.equal(Math.round(rows.reduce((sum, [, v]) => sum + v, 0) * 100) + 0, 0);
  if (iva) assert.equal(rows.find(([id]) => id === "pc_ui_iva_pendiente")[1], -iva);
  console.log("A14", own, iva, rows);
}
