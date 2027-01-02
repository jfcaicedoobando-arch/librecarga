import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { lecturasFusion } from "./auditoriaDocumentos.ts";

const origen = "20000000-1111-4111-8111-111111111111";
const destino = "30000000-1111-4111-8111-111111111111";
const compra = "40000000-1111-4111-8111-111111111111";
const presupuesto = "50000000-1111-4111-8111-111111111111";
const otraCompra = "60000000-1111-4111-8111-111111111111";
const herramienta = lecturasFusion.find(lector => lector.name === "lc_previsualizar_fusion")!;

Deno.test("la revisión acepta una atribución expresa e impide repetir un presupuesto", () => {
  assert(herramienta.schema.safeParse({
    origen, destino, costos: [{ origen: compra, destino: presupuesto }, { origen: otraCompra, destino: null }],
  }).success);
  assert(!herramienta.schema.safeParse({
    origen, destino, costos: [{ origen: compra, destino: presupuesto }, { origen: otraCompra, destino: presupuesto }],
  }).success);
  assert(!herramienta.schema.safeParse({
    origen, destino, costos: [{ origen: compra, destino: null }, { origen: compra, destino: presupuesto }],
  }).success);
});

Deno.test("la revisión mapea los costos sin entregar la fotografía interna", () => {
  const costos = [{ origen: compra, destino: presupuesto }];
  const salida = herramienta.salida({
    apto: true, bloqueos: [], revision: "a".repeat(64),
    origen: { id: origen, folio: "ELIMP00205", master: "031G541553" },
    destino: { id: destino, folio: "ELIMP00264", master: "031G541553" },
    house: "NNBEC260551195", contenedor: "WHSU6389540", factura: "930", importe: 3305, moneda: "USD",
    modalidad: "complementaria", comprasOrigen: 1, consolidado: false, costos,
    costosOrigen: [{ id: compra, moneda: "USD", monto: 2753, secreto: "interno" }],
    costosDestino: [{ id: presupuesto, moneda: "USD", monto: 2753 }],
    antes: { cuenta: "conciliacion-original" },
  }, "https://librecarga.com");
  assertEquals(salida.costos, costos);
  assertEquals(salida.costosDestino, [{ id: presupuesto, moneda: "USD", monto: 2753, factura: null }]);
  assert(!JSON.stringify(salida).includes("conciliacion-original"));
  assert(!JSON.stringify(salida).includes("secreto"));
});
