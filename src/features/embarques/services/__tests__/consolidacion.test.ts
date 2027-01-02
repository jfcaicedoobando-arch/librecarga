import { beforeEach, expect, it, vi } from "vitest";
import { consolidarFusionDocumental, consultarConsolidacion, previsualizarFusionDocumental } from "../consolidacion";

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
