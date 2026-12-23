// Recorrido con dos Postgres reales y los dos componentes de producción. Se simulan
// el proveedor de IA, la transferencia HTTP y el depósito de bytes en Storage.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { sql } from "../local-docker.mjs";

const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const token = hash("laboratorio-2027");
const json = (x) => "'" + JSON.stringify(x).replaceAll("'", "''") + "'::jsonb";
const periodo = { from: "2026-10-01", to: "2026-10-31" };
const comp = "demo";
const actor = "11110000-1000-4000-8000-000000000001";
const claims = "SET LOCAL request.jwt.claims = '" + JSON.stringify({ sub: actor, role: "authenticated" }) + "';";

function prepare() {
  const org = sql("lc", "SELECT organization_id FROM organization_members WHERE user_id='" + actor + "'");
  assert.match(org, /^[a-f0-9-]{36}$/);
  const accounts = ["BBVA", "BASE"].flatMap((bank, b) => ["MXN", "USD"].map((currency, i) => ({
    bank, currency, last4: String(1010 + b * 2 + i), bankId: randomUUID(),
  })));
  sql("lc", "UPDATE lp_connections SET company='demo',credential='laboratorio-2027',state='paused' WHERE org='" + org + "';");
  sql("lp", "BEGIN;" + claims + "SELECT public.lc_set_enabled('demo',true);" +
    "INSERT INTO lc_links(company_id,org_id,rfc,cutoff,token_hash,source_paused) VALUES('demo','" + org +
    "','AAA010101AAA','2026-01-01','" + token + "',true);" +
    "SELECT erp27_publish_banks('" + token + "','" + org + "'," + json(accounts) + ");COMMIT;");
  return accounts.map(({ bank, currency, last4, bankId }, index) => {
    const c = { banco: bank, moneda: currency, numero_cuenta: "0000" + last4, id: bankId, organization_id: org };
    const target = "aux" + index;
    sql("lc", "INSERT INTO cuentas_bancarias(id,organization_id,alias,banco,numero_cuenta,moneda,saldo_inicial,fecha_saldo_inicial) VALUES('" +
      bankId + "','" + org + "','Banco " + index + "','" + bank + "','" + c.numero_cuenta + "','" + currency + "',100,'2026-10-01');");
    sql("lp", "BEGIN;" + claims +
      "INSERT INTO accounts(id,company_id,code,name,type,nature,level,is_affectable,sat_group_code,currency) VALUES('" +
      target + "','demo','102.0" + (index + 2) + "','Banco " + index + "','ACTIVO','DEUDORA',1,true,'102.01','" + currency +
      "'); INSERT INTO lc_mappings(company_id,key,account_id) VALUES('demo','bank:" + bankId + "','" + target + "');COMMIT;");
    const lines = index === 3 ? [] : [34.55, -10].map((amount, n) => ({
      id: randomUUID(), date: "2026-10-06", page: 1, description: n ? "Comisión" : "Depósito",
      reference: "REF" + last4 + "-" + n, amount,
    }));
    const lectura = {
      ...periodo, lines, bank, accountLast4: last4, currency, status: "review", pages: 1, readPages: [1],
      opening: 100, closing: lines.length ? 124.55 : 100, credits: lines.length ? 34.55 : 0,
      debits: lines.length ? 10 : 0, creditCount: lines.length ? 1 : 0, debitCount: lines.length ? 1 : 0,
    };
    return { c, lectura, scope: { company: comp, account: target, year: 2026, month: 10 } };
  });
}

function relay(input, original, rpc) {
  const { id, cuenta } = input;
  assert.match(id, /^[0-9a-f-]{36}$/);
  const lookup = () => rpc("lc", "banco_estado_pdf", { p_accion: "detalle", p_cuenta: cuenta, p_datos: { id } });
  const before = lookup();
  const task = JSON.parse(sql("lc", "SELECT lp_bank_next('" + id + "')") || "null");
  if (!task) return before;
  const { statement: s, lease } = task;
  assert.equal(s.support, "sha256:" + hash(original));
  assert.equal(s.bankId, cuenta);
  const call = "SELECT erp27_receive_bank('" + token + "'," + json(s);
  if (s.version === 1) {
    assert.deepEqual(Buffer.from(task.file, "base64"), original);
    const path = JSON.parse(sql("lp", call + ",true)")).objectName;
    assert.match(path, /^[a-f0-9/-]+\.pdf$/);
    sql("lp", "INSERT INTO storage.objects(bucket_id,name,metadata) VALUES('librecarga-bank','" + path + "'," +
      json({ mimetype: "application/pdf", size: original.length }) + ")");
  } else assert.equal(task.file, null);
  const receipt = JSON.parse(sql("lp", call + ",false)"));
  // Repetir después de simular la pérdida de la primera respuesta.
  assert.deepEqual(JSON.parse(sql("lp", call + ",false)")), receipt);
  assert.equal(receipt.id, id);
  assert.equal(receipt.version, s.version);
  assert.equal(receipt.support, s.support);
  assert.equal(sql("lc", "SELECT lp_bank_ack('" + id + "','" + lease + "'," + s.version + ",'" +
    receipt.receivedAt + "',null)"), "t");
  return lookup();
}

export function statementApp(lc) {
  const imports = lc
    ? 'import {PanelEstadoPdf} from "@/features/tesoreria/components/PanelEstadoPdf";'
    : 'import {useEstadosLibreCarga, EstadosLibreCarga} from "@/views/fiscal-bancos/EstadosLibreCarga";';
  const panel = lc ? '<PanelEstadoPdf cuenta={c} mes="2026-10"/>' :
    '<EstadosLibreCarga scope={scope} statements={useEstadosLibreCarga(scope)}/>';
  return imports + 'import React from "react";import {createRoot} from "react-dom/client";' +
    'import {QueryClient,QueryClientProvider} from "@tanstack/react-query";' +
    "const {scope,c}=window.fixture;function App(){return " + panel + ";}" +
    'createRoot(document.getElementById("root")).render(<QueryClientProvider client={new QueryClient()}><App/></QueryClientProvider>);';
}

export async function checkStatements(browser, bundle, rpc, root, paq) {
  const cases = prepare();
  // Cada alta de cuenta en LC prepara las dos variantes de apertura. Congelar la
  // cola completa al terminar las altas, antes de recibir el primer documento.
  const queue = () => sql("lc", "SELECT jsonb_agg(to_jsonb(q) ORDER BY id) FROM lp_outbox q");
  const before = queue();
  assert.equal(sql("lc", "SELECT count(*) FROM lp_outbox WHERE source LIKE 'opening:%' AND attempts=0"), "8");
  const codes = [await bundle(root, statementApp), await bundle(paq, statementApp)];
  for (const [index, { c, lectura, scope }] of cases.entries()) {
    const bank = c.banco + " " + c.moneda;
    const page = await browser.newPage({ viewport: { width: index % 2 ? 390 : 1366, height: 850 } });
    page.setDefaultTimeout(12000);
    const errors = [];
    const origin = "http://127.0.0.1:55329";
    let side = 0;
    try {
      await page.setContent("<pre>" + JSON.stringify(lectura, null, 2) + "</pre>");
      const buffer = await page.pdf();
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript((data) => { window.fixture = data; }, { c, scope });
      await page.route("**/*", async (route) => {
        const req = route.request();
        const url = new URL(req.url());
        try {
          assert.equal(url.origin, origin);
          if (url.pathname === "/") return await route.fulfill({
            contentType: "text/html", body: '<div id="root"></div><script type="module" src="/test.js"></script>',
          });
          if (url.pathname === "/test.js") return await route.fulfill({ contentType: "text/javascript", body: codes[side] });
          if (url.pathname === "/functions/v1/parse-bank-statement") {
            assert.equal(req.headers()["x-organization-id"], c.organization_id);
            const result = c.banco === "BASE" ? { ...lectura, debitCount: null, creditCount: null } : lectura;
            return await route.fulfill({ json: { lectura: result } });
          }
          if (url.pathname === "/functions/v1/librepaq-sync") {
            const { action, ...selection } = req.postDataJSON();
            if (action === "statement-check") {
              assert.deepEqual(selection, { cuenta: c.id, desde: periodo.from, hasta: periodo.to });
              const result = JSON.parse(sql("lp", "SELECT erp27_bank_preflight('" + token + "','" +
                c.organization_id + "','" + c.id + "','" + c.banco + "','" + c.numero_cuenta.slice(-4) +
                "','" + c.moneda + "','2026-10-01','2026-10-31')"));
              assert.equal(result.ready, true);
              return route.fulfill({ json: { ready: true, ...selection } });
            }
            assert.equal(action, "statement");
            return await route.fulfill(relay(req.postDataJSON(), buffer, rpc));
          }
          assert.ok(url.pathname.startsWith("/rest/v1/rpc/"));
          return await route.fulfill(rpc(side ? "lp" : "lc", url.pathname.split("/").at(-1), req.postDataJSON()));
        } catch (e) {
          errors.push(e.message);
          return route.abort();
        }
      });
      await page.goto(origin);
      await page.getByLabel(/Seleccionar PDF/).setInputFiles({ name: "estado.pdf", mimeType: "application/pdf", buffer });
      const upload = page.getByText("Guardar y compartir PDF");
      assert.equal(await upload.isDisabled(), true);
      const confirmation = page.getByLabel(/Verifiqué en el PDF/);
      await confirmation.check();
      await upload.click();
      await page.getByText(/Lectura lista para revisar/).waitFor();
      assert.equal(sql("lp", "SELECT count(*) FROM bank_statement_lines WHERE account_id='" + scope.account + "'"), "0");
      const verify = page.getByText("Comprobar cifras", { exact: true });
      assert.equal(await verify.isDisabled(), true);
      if (c.banco === "BASE") {
        assert.ok(await page.getByLabel(/Cotejé los saldos/).isDisabled());
        await page.getByLabel("Número de cargos").fill(String(lectura.debitCount));
        await page.getByLabel("Número de abonos").fill(String(lectura.creditCount));
      }
      await page.getByLabel(/Cotejé los saldos/).check();
      await verify.press("Enter");
      await page.getByText(/PDF recibido por el despacho · versión 3/).waitFor();
      side = 1;
      await page.goto(origin + "/?destino");
      await page.getByText(/Lectura verificada · Versión vigente 3/).waitFor();
      if (lectura.lines.length) {
        await page.getByText("Ver movimientos").click();
        await page.getByText(lectura.lines[0].reference, { exact: false }).first().waitFor();
      } else await page.getByText(/0 movimientos/).first().waitFor();
      assert.deepEqual(errors, []);
      console.log("Estado con pausa, 3 versiones y reintento", bank, lectura.lines.length, "líneas");
    } catch (e) {
      console.error(bank, errors.slice(0, 2), (await page.locator("body").innerText()).slice(-620));
      throw e;
    } finally {
      await page.close();
    }
  }
  assert.equal(sql("lp", "SELECT count(*) FROM erp27_bank_evidence WHERE company_id='demo'"), "12");
  assert.equal(sql("lp", "SELECT count(*) FROM bank_statement_lines WHERE account_id like 'aux%'"), "6");
  assert.equal(sql("lp", "SELECT count(*) FROM lc_proposals WHERE company_id='demo'"), "0");
  assert.equal(queue(), before);
  assert.equal(sql("lc", "SELECT state FROM lp_connections"), "paused");
  assert.equal(sql("lc", "SELECT count(*) FROM bbva_movimientos"), "1");
}
