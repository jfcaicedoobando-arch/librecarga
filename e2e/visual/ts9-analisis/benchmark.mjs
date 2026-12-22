import { pathToFileURL } from "node:url";
import path from "node:path";
import { createHash } from "node:crypto";
// Desde cada checkout con Bun. La referencia reproduce los dos find del JSX anterior.
const mode = process.argv[2];
if (mode !== "base" && mode !== "candidate") throw new Error("Usa base o candidate");
const n = 5000;
const imports = (spec) => import(pathToFileURL(path.join(process.cwd(), "src/features", spec)).href);
const { costosDeProveedorFacturas, costosDeNotasProveedor } = await imports("profit/services/estadoResultadosBuckets.ts");
const ids = Array.from({ length: n }, (_, i) => ({
  id: "s-" + i, modo: i % 2 ? "Aéreo" : "Marítimo", tipo_cambio_usd: 16 + i / n, tipo_cambio_eur: null,
}));
const bills = ids.map((_, i) => ({
  id: "b-" + i, embarque_id: ids[n - i - 1].id, fecha_emision: "2026-12-10", subtotal: 125.37, moneda: "USD",
}));
const credits = bills.filter((_, i) => i % 3 === 0).map((b, i) => ({
  id: "n-" + i, proveedor_factura_id: b.id, subtotal: 12.58, moneda: "USD", fecha: "2026-12-11",
}));
const origenes = { embarquesPorFactura: new Map(bills.map(b => [b.id, b.embarque_id])), facturasDelMes: bills };
const tc = (_date, _currency, _type, emb) => ({ usd: emb.tipo_cambio_usd, eur: null });
function calculate() {
  const out = { embarques: [], costos: [], gastosOperativos: [] };
  const index = mode === "base" ? ids : new Map(ids.map(e => [e.id, e]));
  costosDeProveedorFacturas(bills, index, out, tc);
  costosDeNotasProveedor(credits, index, origenes, out, tc);
  return out;
}
function record(phase) {
  const start = performance.now();
  const data = calculate();
  const time = performance.now() - start;
  const hash = createHash("sha256").update(JSON.stringify(data)).digest("hex");
  console.log([mode,n,phase,time.toFixed(3),hash].join(","));
}
record("cold");
record("warm");
const accounts = ids.map((e,i) => ({ id:e.id, code:String(i), name:"Cuenta "+i }));
const segments = accounts.slice(0, Math.floor(n/2));
const mappings = accounts.map((_,i) => ({key:String(i), ...(i%3 ? {account_id:"s-"+(n-1-i)}:{segment_id:"s-"+Math.floor(i/2)})}));
const resolve = mode === "base" ? () => mappings.map(row=>({
  key:row.key,
  target: row.account_id ? accounts.find(a=>a.id===row.account_id) : segments.find(s=>s.id===row.segment_id)
})) : (await imports("contabilidad/catalogSummary.ts")).catalogSummary;
for (const phase of ["cold","warm"]) {
  const start=performance.now();
  const x=resolve({accounts,segments,mappings,parties:[]});
  const elapsed=performance.now()-start;
  const hash=createHash("sha256").update(JSON.stringify(mode==="base"?x:x.mappings)).digest("hex");
  console.log(["catalog-"+mode,n,phase,elapsed.toFixed(3),hash].join(","));
}
