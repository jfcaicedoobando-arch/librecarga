import { strict as assert } from "node:assert";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { facturaUsd, pagoUsd, sustitutoXml } from "../_shared/repFiscal.fixture.ts";
import { nuevo } from "../_shared/repSustitucion.fixture.ts";
import { getSource } from "./sources.ts";

const org = "f0000000-0000-4000-8000-000000000001";
const invoice = "f0000000-0000-4000-8000-000000000002";
const uuid = "f0000000-0000-4000-8000-000000000003";
const source = {
  date: "2026-05-04",
  currency: "MXN",
  amount: 116,
  rate: 1,
  reference: "FAC-2",
  state: "active",
  uuid,
};
const sample = (type = "I", method = "PPD", total = 116) =>
  `<cfdi:Comprobante Version="4.0" TipoDeComprobante="${type}" MetodoPago="${method}" Total="${total}" Moneda="MXN"><cfdi:Complemento><tfd:TimbreFiscalDigital UUID="${uuid}"/></cfdi:Complemento></cfdi:Comprobante>`;
function fixture(fields: Record<string, unknown> = {}, xml = sample(), status = 200) {
  const paths: string[] = [];
  const client = {
    rpc: (name: string, args: Record<string, string>) => {
      assert.equal(name, "lp_source");
      assert.equal(args.p_org, org);
      assert.equal(args.p_cutoff, "2026-05-01");
      return { data: { ...source, ...fields }, error: null };
    },
    storage: {
      from: (bucket: string) => {
        assert.equal(bucket, "facturas");
        return {
          download: (path: string) => {
            paths.push(path);
            return status === 200
              ? { data: new Blob([xml]) }
              : { error: { statusCode: status, message: "Storage" } };
          },
        };
      },
    },
  } as unknown as SupabaseClient;
  return { paths, read: (kind = "sale", id = invoice) => getSource(client, org, kind, id, "2026-05-01") };
}

Deno.test("La entrega conserva el saldo parcial y el soporte de la comisión sin descargar adjuntos", async () => {
  const rows = [
    { kind: "accrual_income", fields: { originalAmount: 156, coveredAmount: 40, coveredOn: "2026-05-12", support: invoice } },
    { kind: "commission", fields: { support: invoice, paymentId: uuid, thirdParty: org } },
    { kind: "commission_payment", fields: { commissions: [{ source: uuid, amount: 116 }] } },
  ];
  for (const { kind, fields } of rows) {
    const test = fixture({ ...fields, _xml: "private", _pdf: "private" });
    assert.deepEqual(await test.read(kind), { ...source, ...fields });
    assert.deepEqual(test.paths, []);
  }
});

Deno.test("La venta conserva el XML original y quita su ubicación del evento", async () => {
  const test = fixture();
  const data = await test.read();
  assert.deepEqual(test.paths, [org + "/emitidas/" + uuid + ".xml"]);
  assert.equal(data.xml, sample());
  assert.equal(data.issue, undefined);
  assert.equal("_xml" in data, false);
});
Deno.test("El primer envío coteja el método del comprobante antes de entregar el XML", async () => {
  for (const kind of ["sale", "purchase"]) {
    const fields = { method: "PPD", _xml: kind === "sale" ? undefined : org + "/cfdi/" + invoice + "/a.xml" };
    const valid = await fixture(fields, sample("I", "PPD")).read(kind);
    assert.equal(valid.issue, undefined);
    for (const xml of [sample("I", "PUE"), sample().replace('MetodoPago="PPD"', "")]) {
      const conflict = await fixture(fields, xml).read(kind);
      assert.match(conflict.issue ?? "", /método de pago/);
      assert.equal(conflict.xml, undefined);
    }
  }
});
Deno.test("Las rutas de otras organizaciones y las de otro documento no son respaldos", async () => {
  for (
    const path of [
      "other/cfdi/" + invoice + "/a.xml",
      org + "/cfdi/other/archivo.xml",
      org + "/cfdi/" + invoice + "/../other/a.xml",
    ]
  ) {
    const test = fixture({ _xml: path });
    const data = await test.read("purchase");
    assert.equal(data.xml, undefined);
    assert.match(data.issue ?? "", /Falta el XML/);
    assert.equal(test.paths.length, 0);
  }
});
Deno.test("La nota de crédito recibe el XML E propio de una URL histórica, sin contactar su host", async () => {
  const path = org + "/nc/" + invoice + "/nota.xml";
  const test = fixture(
    { _xml: "https://archivo.invalid/storage/v1/object/public/facturas/" + path },
    sample("E"),
  );
  assert.equal((await test.read("purchase_credit")).xml, sample("E"));
  assert.deepEqual(test.paths, [path]);
});
Deno.test("Compra y nota de proveedor extranjero con UUID requieren su propio XML sin caer al PDF", async () => {
  for (const [kind, folder, type] of [["purchase", "cfdi", "I"], ["purchase_credit", "nc", "E"]]) {
    const prefix = org + "/" + folder + "/" + invoice + "/factura";
    const fields = {
      _xml: prefix + ".xml", _pdf: prefix + ".pdf", support: "anterior", uuid: " " + uuid + " ", foreign: true,
    };
    const ok = fixture(fields, sample(type));
    const data = await ok.read(kind);
    assert.deepEqual(ok.paths, [fields._xml]);
    assert.equal(data.foreign, false);
    assert.equal(data.uuid, uuid);
    assert.equal(data.xml, sample(type));
    assert.equal(data.issue, undefined);
    assert.equal("_pdf" in data || "_xml" in data || "support" in data, false);
    const missing = fixture(fields, sample(type), 404);
    const blocked = await missing.read(kind);
    assert.deepEqual(missing.paths, [fields._xml]);
    assert.equal(blocked.foreign, false);
    assert.equal(blocked.uuid, uuid);
    assert.equal(blocked.xml, undefined);
    assert.match(blocked.issue ?? "", /Falta el XML original verificable/);
    const cancelled = fixture({ ...fields, state: "cancelled" });
    assert.equal((await cancelled.read(kind)).foreign, false);
    assert.deepEqual(cancelled.paths, []);
  }
});
Deno.test("Diferencias de identidad, moneda o total impiden entregar el XML", async () => {
  for (
    const xml of [
      sample("E"),
      sample().replace(uuid, invoice),
      sample("I", "PPD", 114),
      sample().replace("MXN", "EUR"),
    ]
  ) {
    const data = await fixture({}, xml).read();
    assert.ok(data.issue);
    assert.equal(data.xml, undefined);
  }
});
Deno.test("Sólo la compra PPD confirmada admite seleccionar REP, sin reutilizar su XML", async () => {
  const fields = {
    state: "pending",
    uuid: null,
    relatedUuid: uuid,
    _invoice_id: invoice,
    _invoice_xml: org + "/cfdi/" + invoice + "/c.xml",
  };
  for (const method of ["PPD", "PUE", "otro"]) {
    const test = fixture(fields, sample("I", method));
    const result = await test.read("rep", "supplier:" + invoice);
    assert.equal(result.state, method === "PPD" ? "pending" : "excluded");
    assert.equal(result.xml, undefined);
    assert.equal(result.relatedUuid, uuid);
    assert.equal("_invoice_id" in result, false);
  }
  const usd = fixture({ ...fields, state: "active", currency: "USD", rate: 17 }, sample().replace("MXN", "USD"));
  const supplier = await usd.read("rep", "supplier:" + invoice);
  assert.equal(supplier.issue, undefined);
  assert.equal(supplier.xml, undefined);
});
Deno.test("El RFC de la contraparte debe coincidir en el respaldo identificado", async () => {
  const bad = fixture({ rfc: "ABC010101123" }, sample());
  assert.ok((await bad.read()).issue);
  const xml = sample().replace("<cfdi:Complemento>", '<cfdi:Receptor Rfc="ABC010101123"/><cfdi:Complemento>');
  assert.equal((await fixture({ rfc: "abc010101123" }, xml).read()).xml, xml);
});
Deno.test("Una fuente sin soporte se revisa y las fallas de Storage se reintentan", async () => {
  assert.ok((await fixture({}, sample(), 404).read()).issue);
  await assert.rejects(fixture({}, sample(), 503).read(), /respaldo fiscal/);
});
Deno.test("Egresos extranjeros, eventos bancarios, bajas y REP pendientes no descargan XML", async () => {
  for (
    const [kind, fields] of [["purchase", { foreign: true, uuid: null }], ["payment", {}], ["sale", { state: "cancelled" }], [
      "purchase",
      { state: "excluded" },
    ], ["rep", { state: "pending" }]] as const
  ) {
    const test = fixture(fields);
    const result = await test.read(kind);
    assert.equal(result.xml, undefined);
    assert.deepEqual(test.paths, []);
  }
});
Deno.test("El REP emitido conserva su XML de pago aun cuando el CFDI tiene total cero", async () => {
  const test = fixture({}, sample("P", "PPD", 0));
  const data = await test.read("rep");
  assert.equal(data.xml, sample("P", "PPD", 0));
  assert.equal(data.amount, 116);
});
Deno.test("El REP en divisas coteja la valuación fiscal por fecha de pago antes de entregar el XML", async () => {
  const fields = {
    uuid: nuevo, date: "2026-09-02", paymentOn: pagoUsd.fecha_pago, currency: "USD", rate: 17,
    relatedUuid: facturaUsd.uuid_fiscal.toLowerCase(), method: "transferencia",
  };
  const ok = await fixture(fields, sustitutoXml).read("rep");
  assert.deepEqual(ok, { ...source, ...fields, xml: sustitutoXml });
  for (const rate of [null, 1, 17.0001]) {
    const blocked = await fixture({ ...fields, rate, issue: "Revisar origen" }, sustitutoXml).read("rep");
    assert.match(blocked.issue ?? "", /^Revisar origen\. .*tipo de cambio/);
    assert.equal(blocked.xml, undefined);
    assert.equal(blocked.rate, rate);
  }
});
Deno.test("Sólo la cartola pendiente del mismo banco y organización conserva el dinero por aplicar", async () => {
  const filters = new Map<string, unknown>();
  let verified = true;
  const db = {
    rpc: () => ({
      data: { ...source, state: "pending", support: invoice, bankId: "BBVA", category: "banco_sin_aplicacion" },
    }),
    from: (name: string) => {
      assert.equal(name, "bbva_movimientos");
      const query = {
        select: () => query,
        eq: (key: string, value: unknown) => {
          filters.set(key, value);
          return query;
        },
        is: (key: string, value: unknown) => {
          filters.set(key, value);
          return query;
        },
        maybeSingle: () => ({ data: verified ? { id: invoice } : null, error: null }),
      };
      return query;
    },
  } as unknown as SupabaseClient;
  const read = () => getSource(db, org, "receipt", "bank:" + invoice, "2026-05-01");
  assert.equal((await read()).state, "active");
  for (
    const [key, value] of Object.entries({
      organization_id: org,
      id: invoice,
      cuenta_bancaria_id: "BBVA",
      abono: 116,
      origen: "estado_cuenta",
      estado_conciliacion: "Pendiente",
      pago_factura_id: null,
      deleted_at: null,
    })
  ) assert.equal(filters.get(key), value);
  verified = false;
  assert.equal((await read()).state, "pending");
});
