import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { expect, it, vi } from "vitest";
import EmbarqueDetalle from "../EmbarqueDetalle";

const org = "10000000-1111-4111-8111-111111111111";
const origen = { id: "20000000-1111-4111-8111-111111111111", folio: "IMP001" };
const destino = { id: "30000000-1111-4111-8111-111111111111", folio: "IMP002" };
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("@/hooks/shared/useOrgActiva", () => ({ useOrgActiva: () => ({ organizationId: org }) }));
vi.mock("@/hooks/shared", () => ({
  useCargaExpirada: () => false,
  usePermissions: () => ({ canEdit: false }), useTabsParam: () => ({ activeTab: "resumen" }), useDocumentTitle: vi.fn(),
}));
vi.mock("@/lib/contexts/BreadcrumbContext", () => ({ useRegisterBreadcrumbLabel: vi.fn() }));
vi.mock("../../hooks", () => ({
  calcularEstadoEmbarque: () => "Cerrado", getSiguienteEstado: vi.fn(), useEmbarqueDetalleTracking: () => ({}),
}));
vi.mock("../../hooks/useEmbarqueQueries", () => ({
  useEmbarqueResumen: (id: string) => ({
    embarque: { id, organization_id: org, estado: id === origen.id ? "Cancelado" : "Cerrado",
      expediente: id === origen.id ? origen.folio : destino.folio },
  }),
}));
vi.mock("../../hooks/useBorradorNotaEmbarque", () => ({ useBorradorNotaEmbarque: () => ({}) }));
vi.mock("../../hooks/useEtiquetasMargen", () => ({ useEtiquetasMargen: () => ({}) }));
vi.mock("../../components/DialogEliminarEmbarque", () => ({ default: () => null }));
vi.mock("../../components/DialogDuplicarEmbarque", () => ({ default: () => null }));
vi.mock("../../components/EmbarqueDetalleHeader", () => ({ EmbarqueDetalleHeader: () => null }));
vi.mock("../../components/EmbarqueDetalleTabs", () => ({ EmbarqueDetalleTabs: () => null }));
vi.mock("../../components/tracking/EnlaceTrackingCopiadoDialog", () => ({ EnlaceTrackingCopiadoDialog: () => null }));
vi.mock("../../components/demoras/DemorasPorAutorizar", () => ({ DemorasPorAutorizar: () => null }));
vi.mock("../../components/AprobacionMargenBorrador", () => ({ AprobacionMargenBorrador: () => null }));
vi.mock("../../components/EtiquetaMargenBajo", () => ({ EtiquetaMargenBajo: () => null }));
vi.mock("../EmbarqueDetalleStates", () => ({ LoadingState: () => null, NotFoundState: () => null }));

it("la ruta cambia el aviso y el enlace al pasar del expediente cancelado al conservado", async () => {
  rpc.mockResolvedValue({ data: { origen, destino } });
  render(<QueryClientProvider client={new QueryClient()}>
    <MemoryRouter initialEntries={["/embarques/" + origen.id]}>
      <Routes><Route path="/embarques/:id" element={<EmbarqueDetalle />} /></Routes>
    </MemoryRouter>
  </QueryClientProvider>);
  expect(await screen.findByText("Cancelado por duplicidad")).toBeVisible();
  fireEvent.click(screen.getByRole("link", { name: destino.folio }));
  expect(await screen.findByText("Expediente consolidado")).toBeVisible();
  expect(screen.queryByText("Cancelado por duplicidad")).toBeNull();
  expect(screen.getByRole("link", { name: origen.folio })).toHaveAttribute("href", "/embarques/" + origen.id);
  expect(rpc).toHaveBeenLastCalledWith("embarque_consolidacion", { p_org: org, p_embarque: destino.id });
});
