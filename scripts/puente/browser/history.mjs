// Requiere el puente ya compilado y la empresa A del laboratorio con onboarding completado.
// Los cambios de pestaña, filtros y búsqueda deben dejar intactos ambos diarios y la cola.
import assert from "node:assert/strict";
import { runLocal } from "./driver.mjs";
import { sql } from "../local-docker.mjs";

function snapshot() {
  const revisions = (key, tables) =>
    sql(
      key,
      [
        "BEGIN READ ONLY",
        ...tables.map((name) => "SELECT count(*),coalesce(sum(xmin::text::bigint),0) FROM public." + name),
        "COMMIT",
      ].join(";"),
    );
  return {
    lc: revisions("lc", ["lp_connections", "lp_outbox", "lp_history"]),
    lp: revisions("lp", ["lc_links", "lc_proposals", "cfdi_documents", "polizas", "poliza_movements"]),
  };
}

const button = (page, name) => page.getByRole("button", { name, exact: true });
async function read(page, endpoint, trigger) {
  const [reply] = await Promise.all([
    page.waitForResponse((response) => {
      if (!response.url().endsWith(endpoint) || response.request().method() !== "POST") return false;
      return (
        !endpoint.endsWith("librepaq-sync") || response.request().postDataJSON()?.action === "history-preview"
      );
    }),
    trigger(),
  ]);
  assert.equal(reply.status(), 200, "No se pudo consultar " + endpoint);
  return reply.json();
}

async function checkOrigin(open, sample) {
  const { page, errors } = await open(
    "lc",
    sample ? "lc-" + sample : "lc-admin",
    "/contabilidad/librepaq",
    390,
  );
  const month = page.getByLabel("Mes para revisar", { exact: true });
  await month.waitFor();
  const actions = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/librepaq-sync") && r.method() === "POST") actions.push(r.postDataJSON()?.action);
  });
  await month.fill("11/2026");
  const result = await read(page, "/functions/v1/librepaq-sync", () => button(page, "Consultar mes").click());
  assert.equal(result.month, "2026-11-01");
  assert.ok(result.total > 0);
  assert.equal(result.ready + result.review + result.cancelled, result.total);
  assert.equal(result.newEvents + result.queued + result.unchanged, result.total);
  assert.equal(
    result.kinds.reduce((n, k) => n + k.total, 0),
    result.total,
  );
  assert.equal("_selected" in result, false);
  await page
    .getByText(
      "Vista previa de noviembre 2026 · " +
        result.total +
        (result.total === 1 ? " movimiento" : " movimientos"),
      { exact: true },
    )
    .waitFor();
  await page.getByText("Desglose por tipo de movimiento").click();
  const repeat = await read(page, "/functions/v1/librepaq-sync", () =>
    button(page, "Actualizar vista previa").click(),
  );
  assert.deepEqual(repeat, result);
  await button(page, "Actualizar vista previa").waitFor();
  assert.deepEqual(
    actions.filter((item) => item !== "status"),
    ["history-preview", "history-preview"],
  );
  assert.deepEqual(errors, []);
  console.log("LibreCarga · vista móvil de noviembre y segunda consulta estable", result.total);
}

async function checkReceiver(open, sample) {
  const { page, errors } = await open(
    "lp",
    sample ? "lp-" + sample : "lp-contador",
    "/integraciones/librecarga",
  );
  const report = (trigger) => read(page, "/rest/v1/rpc/lc_history_report", trigger);
  const year = await report(() => button(page, "Histórico").click());
  await page.getByText("Cruce documental · 2026", { exact: true }).waitFor();
  assert.equal(
    Object.values(year.counts).reduce((sum, n) => sum + n, 0),
    year.total,
  );
  if (sample) {
    assert.equal(year.uniqueUuids, 12);
    assert.equal(year.counts.linked + year.counts.candidate, 12);
    assert.equal(year.total, 12 + year.counts.candidate);
    assert.equal(year.counts.vault_only, year.counts.candidate);
  }
  const month = await report(() =>
    page.getByRole("combobox", { name: "Mes", exact: true }).selectOption("11"),
  );
  assert.ok(month.total > 0 && month.total <= year.total);
  assert.ok(month.rows.every((row) => row.date.startsWith("2026-11")));
  const category = month.rows[0].category;
  const filtered = await report(() =>
    page.getByRole("combobox", { name: "Resultado", exact: true }).selectOption(category),
  );
  assert.equal(filtered.total, month.counts[category]);
  assert.ok(filtered.rows.every((row) => row.category === category));
  const list = page.getByRole("list", { name: "Cruce documental" });
  await list.waitFor();
  assert.equal(await list.getByRole("listitem").count(), filtered.rows.length);
  await page
    .getByRole("searchbox", { name: "UUID, referencia o folio de póliza" })
    .fill("PRUEBA-SIN-COINCIDENCIAS-000");
  const empty = await report(() => button(page, "Consultar").click());
  assert.equal(empty.total, 0);
  await page.getByText(/Sin registros para este filtro/).waitFor();
  assert.deepEqual(errors, []);
  console.log("LibrePaq · cruce anual, noviembre, filtro y búsqueda", year.total, month.total);
}

await runLocal(async (open) => {
  const before = snapshot();
  const sample = process.argv.includes("--sample")
    ? sql(
        "lc",
        `
    SELECT company FROM lp_connections WHERE company LIKE 'hist_%'
      AND state='paused' AND cutoff='2026-01-01' ORDER BY modified_at DESC LIMIT 1`,
      )
    : null;
  if (sample !== null) assert.match(sample, /^hist_[0-9a-f]{8}-[0-9a-f]{3}$/);
  await checkOrigin(open, sample);
  await checkReceiver(open, sample);
  assert.deepEqual(snapshot(), before, "Las consultas alteraron registros de integración o contabilidad");
  console.log("Cola, propuestas, documentos y pólizas sin cambios");
});
