/** Requiere una pareja batch_ nueva y pausada con cinco provisiones de costo en MXN. */
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { runLocal } from "./driver.mjs";
import { url } from "./apps.mjs";
import { sql } from "../local-docker.mjs";
import { address } from "../local-fixtures.mjs";
import { checkBatchAcknowledgements } from "../local-review-pair.mjs";

const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const endpoint = "/rest/v1/rpc/lc_review_batch";

// Comparar centavos por póliza evita que dos descuadres se compensen en el total.
function snapshot(co) {
  return JSON.parse(
    sql(
      "lp",
      `WITH journals AS (
        SELECT p.id, count(m.poliza_id) AS lines,
          round(sum(m.cargo)*100)::bigint AS debit,
          round(sum(m.abono)*100)::bigint AS credit
        FROM polizas p LEFT JOIN poliza_movements m ON m.poliza_id=p.id
        WHERE p.company_id='${co}' GROUP BY p.id
      )
      SELECT jsonb_build_object(
        'journals', coalesce((SELECT jsonb_object_agg(id,to_jsonb(j)-'id') FROM journals j),'{}'),
        'receipts', (SELECT count(*) FROM lc_batch_receipts WHERE company_id='${co}'),
        'cases', (SELECT jsonb_object_agg(id,jsonb_build_object(
          'status',status,'journal',poliza_id,'state',data->>'state','currency',data->>'currency',
          'month',left(data->>'date',7),'cents',round((data->>'amount')::numeric*100)::bigint))
          FROM lc_proposals WHERE company_id='${co}' AND kind='accrual_cost')
      )`,
    ),
  );
}

function verifyPosted(before, after, selected, excluded) {
  assert.equal(after.receipts, 1);
  assert.equal(Object.keys(after.journals).length, 4);
  assert.equal(Object.keys(after.cases).length, 5);
  assert.deepEqual(after.cases[excluded], before.cases[excluded]);
  const ids = new Set();
  for (const id of selected) {
    const { status, journal } = after.cases[id];
    assert.equal(status, "approved");
    assert.ok(journal);
    ids.add(journal);
    const { cents } = before.cases[id];
    assert.deepEqual(after.journals[journal], { lines: 2, debit: cents, credit: cents });
  }
  assert.equal(ids.size, 4);
}

await runLocal(async (open) => {
  const co = sql(
    "lc",
    `SELECT c.company FROM lp_connections c
      WHERE c.company ~ '^batch_[0-9a-f]{8}-[0-9a-f]{3}$' AND c.state='paused'
      AND EXISTS (SELECT FROM lp_outbox b WHERE b.org=c.org AND b.kind='accrual_cost')
      ORDER BY c.modified_at DESC LIMIT 1`,
  );
  assert.match(co, /^batch_[0-9a-f]{8}-[0-9a-f]{3}$/);
  const before = snapshot(co);
  const cases = Object.values(before.cases);
  assert.equal(cases.length, 5);
  assert.equal(before.receipts, 0);
  assert.deepEqual(before.journals, {});
  assert.equal(new Set(cases.map((p) => p.month)).size, 1);
  for (const p of cases) {
    assert.equal(p.status, "pending");
    assert.equal(p.state, "active");
    assert.equal(p.journal, null);
    assert.equal(p.currency, "MXN");
    assert.ok(p.cents > 0);
  }

  const { page, errors, issues } = await open("lp", "lp-" + co, "/integraciones/librecarga");
  const attempts = [];
  // Perder el primer acuse sólo después de obtener la respuesta real, sin
  // interceptar otros RPC ni permitir al navegador salir del origen local.
  await page.route(url("lp") + endpoint + "*", async (route) => {
    // El resolvedor aislado de Chromium no afecta al cliente HTTP de Node en Windows.
    const post = () => route.fetch({ url: address("lp") + endpoint, maxRedirects: 0 });
    const [response, simultaneous] = await Promise.all([post(), attempts.length ? null : post()]);
    if (simultaneous) {
      assert.ok(simultaneous.ok());
      assert.deepEqual(await simultaneous.json(), await response.json());
    }
    if (!response.ok()) return route.fulfill({ response });
    attempts.push({ request: route.request().postDataJSON(), receipt: await response.json() });
    if (attempts.length === 1) {
      return route.fulfill({
        status: 503,
        json: { code: "ACK_LOST", message: "Acuse perdido en laboratorio" },
      });
    }
    return route.fulfill({ response });
  });

  try {
    await button(page, "Por causa").click();
    const group = page.locator('li[data-cause="manual:accrual_cost"]');
    await group.getByText(/5 por revisar/).waitFor();
    await button(group, "Ver afectados").click();
    const rows = page.locator("li[data-event]");
    const excluded = await rows.first().getAttribute("data-event");
    assert.ok(before.cases[excluded]);
    await button(rows.first(), "Excluir de revisión").click();
    await page.getByText("4 de 4 casos", { exact: true }).waitFor();
    await button(page, "Seleccionar lote").click();
    const selected = await rows.evaluateAll((els) => els.map((e) => e.dataset.event));
    assert.deepEqual([...selected, excluded].sort(), Object.keys(before.cases).sort());
    const preview = button(page, "Previsualizar lote");
    assert.equal(await rows.locator("input:checked").count(), 0);
    for (let i = 0; i < selected.length; i++) {
      await rows.nth(i).getByRole("checkbox").check();
      assert.equal(await preview.isDisabled(), i === 0);
    }
    await preview.click();
    const dialog = page.getByRole("alertdialog", { name: "Confirmar lote · 4 propuestas" });
    await dialog.waitFor();
    const journals = dialog.getByRole("list", { name: "Pólizas del lote" });
    assert.equal(await journals.locator(":scope > li").count(), 4);
    const cents = selected.reduce((sum, id) => sum + before.cases[id].cents, 0);
    const total = new Intl.NumberFormat("es-MX", {
      style: "currency",
      currency: "MXN",
      currencyDisplay: "code",
    }).format(cents / 100);
    await dialog.getByText(`Total del lote · Cargos ${total} · Abonos ${total}`, { exact: true }).waitFor();
    const approve = button(dialog, "Aprobar lote");
    assert.equal(await approve.isDisabled(), true);
    await dialog.getByRole("checkbox", { name: /Revisé todas las partidas/ }).check();
    assert.equal(await approve.isEnabled(), true);
    assert.deepEqual(snapshot(co), before);
    assert.equal(attempts.length, 0);

    await approve.click();
    await dialog.getByRole("alert").filter({ hasText: /recuperar el acuse/ }).waitFor();
    assert.equal(attempts.length, 1);
    const posted = snapshot(co);
    verifyPosted(before, posted, selected, excluded);
    await button(dialog, "Reintentar confirmación").click();
    await page.getByText(/Lote aprobado. Se registraron 4 pólizas/).waitFor();
    assert.equal(attempts.length, 2);
    assert.ok(isDeepStrictEqual(attempts[0], attempts[1]), "Cambió la solicitud o su acuse");
    assert.equal(attempts[1].request.p_request, attempts[1].receipt.requestId);
    assert.equal(attempts[1].receipt.count, 4);
    await button(page, "Excepciones (1)").click();
    await page.getByText("1 de 1 casos", { exact: true }).waitFor();
    assert.equal(await rows.first().getAttribute("data-event"), excluded);
    assert.deepEqual(snapshot(co), posted);
    assert.deepEqual(errors, []);
    assert.deepEqual(issues.filter(([path]) => path === endpoint), [[endpoint, 503]]);
    await checkBatchAcknowledgements(co);
    assert.deepEqual(snapshot(co), posted);
    console.log(
      "5 provisiones, 1 excepción, 4 pólizas, 8 partidas cuadradas y un solo acuse tras el reintento.",
    );
  } catch (error) {
    console.error("Falló la aprobación del lote", errors, issues);
    throw error;
  }
});
