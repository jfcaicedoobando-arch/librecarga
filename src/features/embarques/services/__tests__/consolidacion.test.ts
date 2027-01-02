import { beforeEach, expect, it, vi } from "vitest";
import {
  consolidarFusionComplementaria, consolidarFusionDocumental, consultarConsolidacion,
  previsualizarFusionComplementaria, previsualizarFusionDocumental, type VistaComplementaria,
} from "../consolidacion";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), fetchId: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock("../queries/detalle", () => ({ fetchEmbarqueIdPorExpediente: mocks.fetchId }));

const org = "10000000-1111-4111-8111-111111111111";
const origen = { id: "20000000-1111-4111-8111-111111111111", folio: "IMP140", master: "SO-1" };
const destino = { id: "30000000-1111-4111-8111-111111111111", folio: "IMP222", master: "MBL-1" };
const acuse = { origen, destino, modalidad: "documental" };
const vista = {
  apto: true, bloqueos: [], revision: "abc", origen, destino, house: "HBL-1", contenedor: "ABC-1",
  factura: "838", importe: 3305, moneda: "USD", consolidado: false, costosOrigen: [],
};
const par = { p_org: org, p_origen: origen.id, p_destino: destino.id };

beforeEach(() => vi.resetAllMocks());

it("resuelve el destino por folio en la organización y aplica únicamente la revisión obtenida", async () => {
  mocks.fetchId.mockResolvedValue(destino.id);
  mocks.rpc.mockResolvedValueOnce({ data: vista }).mockResolvedValueOnce({ data: acuse });
  const previa = await previsualizarFusionDocumental(org, origen.id, " imp222 ");
  expect(mocks.fetchId).toHaveBeenCalledWith("IMP222", org);
  expect(mocks.rpc).toHaveBeenCalledWith("previsualizar_consolidacion_documental", par);
  expect(previa).toEqual(vista);
  const motivo = "Confirmo la orden SO-1 y el BL MBL-1.";
  await expect(consolidarFusionDocumental(org, vista, motivo)).resolves.toMatchObject({ modalidad: "documental" });
  expect(mocks.rpc).toHaveBeenLastCalledWith("consolidar_embarques_documental", { ...par, p_revision: "abc", p_motivo: motivo });
});

it("descarta folios propios, revisiones bloqueadas y respuestas de otro expediente", async () => {
  mocks.fetchId.mockResolvedValueOnce(origen.id).mockResolvedValueOnce(destino.id);
  await expect(previsualizarFusionDocumental(org, origen.id, "IMP140")).resolves.toBeNull();
  await expect(consolidarFusionDocumental(org, { ...vista, apto: false }, "motivo")).rejects.toThrow("Revisa");
  expect(mocks.rpc).not.toHaveBeenCalled();
  mocks.rpc.mockResolvedValueOnce({ data: { ...vista, destino: origen } }).mockResolvedValueOnce({ data: { ...acuse, destino: origen } });
  await expect(previsualizarFusionDocumental(org, origen.id, "IMP222")).rejects.toThrow("otro expediente");
  await expect(consolidarFusionDocumental(org, vista, "motivo")).rejects.toThrow("otro expediente");
});

it("mantiene la lectura de fusiones previas y distingue un antecedente documental", async () => {
  mocks.rpc.mockResolvedValueOnce({ data: { origen, destino } }).mockResolvedValueOnce({ data: acuse });
  await expect(consultarConsolidacion(org, origen.id)).resolves.toMatchObject({ cancelado: true });
  await expect(consultarConsolidacion(org, destino.id)).resolves.toMatchObject({ cancelado: false, modalidad: "documental" });
});

const origenCosto = "50000000-1111-4111-8111-111111111111";
const origenAjuste = "60000000-1111-4111-8111-111111111111";
const destinoCosto = "70000000-1111-4111-8111-111111111111";
const facturaId = "80000000-1111-4111-8111-111111111111";
const mapa = [{ origen: origenCosto, destino: destinoCosto }, { origen: origenAjuste, destino: null }];
const complementaria: VistaComplementaria = {
  ...vista, modalidad: "complementaria",
  costosOrigen: [
    { id: origenCosto, concepto: "Flete", proveedor: "Agente", moneda: "USD", monto: 100,
      factura: "X-14", facturaId, ajuste: false, asignaciones: 1 },
    { id: origenAjuste, concepto: "Ajuste de flete", proveedor: "Agente", moneda: "USD", monto: 5,
      factura: "X-14", facturaId, ajuste: true, asignaciones: 1 },
  ],
  costosDestino: [{ id: destinoCosto, concepto: "Flete previsto", proveedor: "Agente", moneda: "USD", monto: 100 }],
  costos: mapa,
};

it("envía el mapa explícito y conserva la revisión exacta con los costos en el acuse", async () => {
  const acuseComplementario = { origen, destino, modalidad: "complementaria", costos: [...mapa].reverse() };
  mocks.fetchId.mockResolvedValue(destino.id);
  mocks.rpc.mockResolvedValueOnce({ data: complementaria }).mockResolvedValueOnce({ data: acuseComplementario });
  const previa = await previsualizarFusionComplementaria(org, origen.id, " imp222 ", mapa);
  expect(mocks.fetchId).toHaveBeenCalledWith("IMP222", org);
  expect(mocks.rpc).toHaveBeenCalledWith("previsualizar_consolidacion_complementaria", { ...par, p_costos: mapa });
  expect(previa).toEqual(complementaria);
  const motivo = "La factura del origen cuenta con su pago aplicado y coincide con el embarque.";
  await expect(consolidarFusionComplementaria(org, complementaria, motivo)).resolves.toMatchObject({
    modalidad: "complementaria", costos: [...mapa].reverse(),
  });
  expect(mocks.rpc).toHaveBeenLastCalledWith("consolidar_embarques_complementaria", {
    ...par, p_costos: mapa, p_revision: "abc", p_motivo: motivo,
  });
});

it("bloquea mapas duplicados y rechaza revisiones o acuses que cambian la asignación", async () => {
  const otroMapa = [{ origen: origenCosto, destino: null }, { origen: origenAjuste, destino: null }];
  mocks.fetchId.mockResolvedValue(destino.id);
  mocks.rpc.mockResolvedValueOnce({ data: { ...complementaria, costos: otroMapa } })
    .mockResolvedValueOnce({ data: { origen, destino, modalidad: "complementaria", costos: otroMapa } });
  await expect(consolidarFusionComplementaria(org, { ...complementaria, costos: [mapa[0], mapa[0]] }, "motivo"))
    .rejects.toThrow("Revisa cada compra");
  expect(mocks.rpc).not.toHaveBeenCalled();
  await expect(previsualizarFusionComplementaria(org, origen.id, "IMP222", mapa))
    .rejects.toThrow("difiere de la selección");
  await expect(consolidarFusionComplementaria(org, complementaria, "motivo"))
    .rejects.toThrow("otra revisión");
});
