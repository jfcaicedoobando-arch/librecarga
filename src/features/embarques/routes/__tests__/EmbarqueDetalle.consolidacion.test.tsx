import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import EmbarqueDetalle from "../EmbarqueDetalle";

const org = "10000000-1111-4111-8111-111111111111";
const origen = { id: "20000000-1111-4111-8111-111111111111", folio: "IMP001" };
const destino = { id: "30000000-1111-4111-8111-111111111111", folio: "IMP002" };
const rpc = vi.hoisted(() => vi.fn());
const permisos = vi.hoisted(() => ({ canEdit: false, role: null as "admin_org" | null }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("@/hooks/shared/useOrgActiva", () => ({ useOrgActiva: () => ({ organizationId: org }) }));
vi.mock("@/hooks/shared", () => ({
  useCargaExpirada: () => false,
  usePermissions: () => permisos, useTabsParam: () => ({ activeTab: "resumen" }), useDocumentTitle: vi.fn(),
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
vi.mock("../../components/DialogEliminarEmbarque", () => ({
  default: ({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) =>
    open ? <button onClick={() => onOpenChange(false)}>Cerrar revisión de baja</button> : null,
}));
vi.mock("../../components/SeguimientoAuditoria", () => ({ SeguimientoAuditoria: () => null }));
vi.mock("../../components/DialogDuplicarEmbarque", () => ({ default: () => null }));
vi.mock("../../components/EmbarqueDetalleHeader", () => ({ EmbarqueDetalleHeader: () => null }));
vi.mock("../../components/EmbarqueDetalleTabs", () => ({
  EmbarqueDetalleTabs: ({ destinoComplementario }: { destinoComplementario?: boolean }) =>
    destinoComplementario ? <div>Conciliación atribuida</div> : null,
}));
vi.mock("../../components/tracking/EnlaceTrackingCopiadoDialog", () => ({ EnlaceTrackingCopiadoDialog: () => null }));
vi.mock("../../components/demoras/DemorasPorAutorizar", () => ({ DemorasPorAutorizar: () => null }));
vi.mock("../../components/AprobacionMargenBorrador", () => ({ AprobacionMargenBorrador: () => null }));
vi.mock("../../components/EtiquetaMargenBajo", () => ({ EtiquetaMargenBajo: () => null }));
vi.mock("../EmbarqueDetalleStates", () => ({ LoadingState: () => null, NotFoundState: () => null }));

afterEach(() => {
  permisos.canEdit = false;
  permisos.role = null;
  rpc.mockReset();
});

function abrir(url: string) {
  render(<QueryClientProvider client={new QueryClient()}>
    <MemoryRouter initialEntries={[url]}>
      <Routes><Route path="/embarques/:id" element={<EmbarqueDetalle />} /></Routes>
    </MemoryRouter>
  </QueryClientProvider>);
}

it("la ruta cambia el aviso y el enlace al pasar del expediente cancelado al conservado", async () => {
  rpc.mockResolvedValue({ data: { origen, destino } });
  abrir("/embarques/" + origen.id);
  expect(await screen.findByText("Cancelado por duplicidad")).toBeVisible();
  fireEvent.click(screen.getByRole("link", { name: destino.folio }));
  expect(await screen.findByText("Expediente consolidado")).toBeVisible();
  expect(screen.queryByText("Cancelado por duplicidad")).toBeNull();
  expect(screen.getByRole("link", { name: origen.folio })).toHaveAttribute("href", "/embarques/" + origen.id);
  expect(rpc).toHaveBeenLastCalledWith("embarque_consolidacion", { p_org: org, p_embarque: destino.id });
});

it("un enlace de auditoría abre y cierra el diálogo de revisión sin solicitar la baja", async () => {
  permisos.canEdit = true;
  permisos.role = "admin_org";
  rpc.mockResolvedValue({ data: null });
  abrir("/embarques/" + origen.id + "?accion=revisar-baja");
  fireEvent.click(await screen.findByRole("button", { name: "Cerrar revisión de baja" }));
  expect(screen.queryByRole("button", { name: "Cerrar revisión de baja" })).not.toBeInTheDocument();
  expect(rpc).toHaveBeenCalledExactlyOnceWith("embarque_consolidacion", { p_org: org, p_embarque: origen.id });
});

it.each(["documental", "complementaria"])("la liga de revisión no abre la baja de un antecedente de fusión %s", async (modalidad) => {
  permisos.canEdit = true;
  permisos.role = "admin_org";
  rpc.mockResolvedValue({ data: { origen, destino, modalidad } });
  abrir("/embarques/" + origen.id + "?accion=revisar-baja");
  expect(await screen.findByText(`Antecedente de fusión ${modalidad}`)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Cerrar revisión de baja" })).not.toBeInTheDocument();
});

it("habilita la conciliación atribuida sólo en el expediente complementario de destino", async () => {
  rpc.mockResolvedValue({ data: { origen, destino, modalidad: "complementaria" } });
  abrir("/embarques/" + origen.id);
  expect(await screen.findByText("Antecedente de fusión complementaria")).toBeVisible();
  expect(screen.queryByText("Conciliación atribuida")).toBeNull();
  fireEvent.click(screen.getByRole("link", { name: destino.folio }));
  expect(await screen.findByText("Conciliación atribuida")).toBeVisible();
});
