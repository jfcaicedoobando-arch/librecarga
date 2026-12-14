// La empresa recién creada por regresion19/recorrido es la única que se modifica.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
export async function verifyJournal(
  { slug, co, evt, lost, request, t, count, edge, ok, lp, close, sync, review, l, day },
) {
  execFileSync("node", [fileURLToPath(new URL("./concepto.mjs", import.meta.url)), slug], {
    stdio: "inherit",
    windowsHide: true,
  });
  const original = await evt(lost);
  assert.equal(original.status, "approved");
  assert.ok(original.poliza_id);
  const del = await request("lp", "/rest/v1/rpc/delete_poliza_atomic", {
    p_company_id: co,
    p_poliza_id: original.poliza_id,
  }, t.access_token);
  assert.equal(del.data.message, "LC_JOURNAL_LINKED");
  assert.equal(count(), 3);
  const actual = async () => {
    const orig = await evt(lost);
    const source = ok(await edge("status")).events.find((v) => v.id === original.id);
    return {
      polizas: count(),
      estadoEmisor: source.status,
      estadoReceptor: orig.status,
      polizaVigente: lp("select lc_posted('" + co + "','" + original.poliza_id + "',null)") === "t",
      enExcepciones: (await close("2026-11-30", "exceptions")).some((x) => x.event_id === original.id),
    };
  };
  await sync();
  await sync();
  const expected = {
    polizas: 3,
    estadoEmisor: "approved",
    estadoReceptor: "approved",
    polizaVigente: true,
    enExcepciones: false,
  };
  assert.deepEqual(await actual(), expected);
  const repeat = ok(await review(l, day));
  assert.equal(repeat.poliza_id, original.poliza_id);
  assert.deepEqual(await actual(), expected);
  console.log("A01 y A17. Historial vigente, reintento estable y corte original recuperado.");
}
