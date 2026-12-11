import { beforeEach, expect, it, vi } from "vitest";
import { fletePorPeso } from "@/features/costeo/domain/tarifaPorPeso";
import { toMultimodoInitial, recargosInicialesAgente } from "../../routes/_sections/agenteTarifaRutaLabel";
import { fetchAgenteTarifas } from "../tarifas";

vi.mock("@/features/costeo", () => ({ origenDe: vi.fn(), destinoDe: vi.fn(), etiquetaRutaCompleta: vi.fn() }));
const m = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: m.supabase }));
beforeEach(() => m.resetResults());
function filas(tabla: string, data: unknown[]) {
  m.setTableResultOnce(tabla, { data, error: null });
}

it.each(["Aéreo", "Terrestre"])("OP116-002: al duplicar en modo %s se conservan la escala y el mínimo sin reutilizar identificadores", async (modo) => {
  filas("costeo_tarifas", [{
    id: "tarifa", modo, submodalidad: "LTL", moneda: "USD", flete_base: 5, minimo: 200,
    aeropuerto_origen: "MEX", aeropuerto_destino: "LAX", origen_ciudad: "Puebla", destino_ciudad: "Toluca",
    costeo_tarifa_tramos: [{ id: "100", desde_kg: "100", precio: "3" }, { id: "45", desde_kg: "45", precio: "4" }],
  }]);
  const [original] = await fetchAgenteTarifas();
  expect(m.tableCalls[0].opArgs[0][0]).toContain("costeo_tarifa_tramos(desde_kg, precio)");
  const copia = toMultimodoInitial(original);
  expect(copia.tramos).toEqual([{ desde_kg: 45, precio: 4 }, { desde_kg: 100, precio: 3 }]);
  expect(copia.tramos).not.toBe(original.tramos);
  expect(copia.origen).toBe(modo === "Aéreo" ? "MEX" : "Puebla");
  expect(fletePorPeso(copia.tramos ?? [], 200, copia.flete_base ?? 0, copia.minimo ?? null)).toBe(600);
  expect(fletePorPeso(copia.tramos ?? [], 1, copia.flete_base ?? 0, copia.minimo ?? null)).toBe(200);
});

it("OP116-002: conserva el recargo local con impuesto, base, mínimo y proveedor al duplicar", () => {
  const cargo = {
    concepto: "Maniobra", lado: "origen", monto: 40, moneda: "MXN", incluido_en_total: false, minimo: 15,
    proveedor: "Agente", ambito: "local", aplica_impuesto: true, base: "por_embarque",
  } as const;
  const original = { ...cargo, tarifa_id: "previa", id: "cargo" };
  expect(recargosInicialesAgente([original], false)).toEqual([cargo]);
  expect(recargosInicialesAgente([original], true)).toEqual([{ ...cargo, id: "cargo" }]);
});

it("OP116-007: la única rechazada en la segunda página sí llega a las pestañas del agente", async () => {
  filas("costeo_tarifas", Array.from({ length: 1000 }, (_, i) => ({ id: "t-" + i, estado_aprobacion: "vigente" })));
  filas("costeo_tarifas", [{ id: "final", estado_aprobacion: "rechazada" }]);
  const lista = await fetchAgenteTarifas();
  expect(lista.filter((t) => t.estado_aprobacion === "rechazada").map((t) => t.id)).toEqual(["final"]);
  expect(m.tableCalls[1].opArgs).toEqual(expect.arrayContaining([["id"], [1000, 1999]]));
});
