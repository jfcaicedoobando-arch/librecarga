import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { VerificacionDocumentalPendiente } from "../../hooks/useDocsFaltantesParaEstado";
import type { EmbarqueRow } from "../../types/embarque";
import { EmbarqueDetalleHeader } from "../EmbarqueDetalleHeader";
import { EmbarqueDetalleTabs } from "../EmbarqueDetalleTabs";

const mock = vi.hoisted(() => ({
  avance: vi.fn(),
  reintento: vi.fn(),
  verificacion: undefined as VerificacionDocumentalPendiente | undefined,
  faltantes: [] as string[],
}));

vi.mock("@/hooks/shared/useVolver", () => ({ useVolver: () => "/embarques" }));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ isAdmin: true, role: "admin" }) }));
vi.mock("@/features/cotizacion/hooks", () => ({ useCotizacionFolio: () => ({}) }));
vi.mock("../EmbarqueBadgeAdmin", () => ({ EmbarqueBadgeAdmin: () => null }));
vi.mock("../EmbarqueHeaderDialogs", () => ({ EmbarqueHeaderDialogs: () => null }));
vi.mock("../EmbarqueDetalleHeaderActions", () => ({
  EmbarqueDetalleHeaderActions: ({ acciones }: { acciones: { onAvanzarEstado: () => void } }) => (
    <button type="button" onClick={acciones.onAvanzarEstado}>Avanzar</button>
  ),
}));
vi.mock("../tracking/ConfirmarFechaEntrega", () => ({
  ConfirmarFechaEntrega: ({ confirmar }: { confirmar: (fecha: string) => Promise<void> }) => (
    <button type="button" onClick={() => void confirmar("2026-12-29")}>Confirmar fecha de entrega</button>
  ),
}));
vi.mock("@/features/embarques/hooks/useEmbarqueEstadoActions", () => ({
  useEmbarqueEstadoActions: () => ({
    handleAvanzarEstado: mock.avance,
    avanzarEstado: { isPending: false },
    reabrirEmbarque: { isPending: false },
    docsFaltantes: mock.faltantes,
    sinVerificar: mock.verificacion,
  }),
}));
vi.mock("@/features/embarques/hooks/useDocsFaltantesParaEstado", () => ({
  useDocsFaltantesParaEstado: () => ({ faltantes: mock.faltantes, sinVerificar: mock.verificacion }),
}));
vi.mock("@/features/embarques/hooks/useCierreEmbarque", () => ({ useValidacionCierre: () => ({}) }));
vi.mock("@/features/embarques/hooks/useContenedoresEmbarque", () => ({ useContenedoresEmbarque: () => ({}) }));
vi.mock("@/features/embarques/hooks/useGarantiasContenedor", () => ({ useGarantiasContenedor: () => ({}) }));
vi.mock("@/features/embarques/hooks/useEmbarqueDetalleSecciones", () => ({
  useEmbarqueConceptosDetalle: () => ({}),
  useEmbarqueDocumentosDetalle: () => ({}),
  useEmbarqueFacturasDetalle: () => ({}),
  useEmbarqueNotasDetalle: () => ({}),
}));
vi.mock("@/features/almacenaje/hooks/useAlmacenajeOperacion", () => ({ useAlmacenajeOperacion: () => ({}) }));
vi.mock("../_sections/DocumentosDetalleContenido", () => ({
  default: ({ docsSinVerificar }: { docsSinVerificar: boolean }) => (
    <p>{docsSinVerificar ? "Consulta pendiente" : "Requisitos consultados"}</p>
  ),
}));

const embarque = {
  id: "embarque-de-prueba",
  expediente: "EMB-01",
  estado: "En Tránsito",
  modo: "Marítimo",
  cliente_nombre: "Cliente de prueba",
} as EmbarqueRow;
const noop = () => undefined;

function header(siguienteEstado: string) {
  return (
    <MemoryRouter>
      <TooltipProvider>
        <EmbarqueDetalleHeader embarque={embarque} embarqueId={embarque.id} estadoVisual={embarque.estado}
          siguienteEstado={siguienteEstado} canEdit trackingPending={false} tieneLinkActivo={false}
          onCompartirTracking={noop} onRevocarTracking={noop} onAbrirEliminar={noop}
          onAbrirDuplicar={noop} onNavigateTab={noop} />
      </TooltipProvider>
    </MemoryRouter>
  );
}

function tabs() {
  return (
    <TooltipProvider>
      <EmbarqueDetalleTabs embarque={embarque} embarqueId={embarque.id} estadoVisual={embarque.estado}
        activeTab="documentos" setActiveTab={noop} canEdit
        borradorNota={{ texto: "", setTexto: noop, enviarNota: async () => undefined, enviando: false }} />
    </TooltipProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mock.verificacion = undefined;
  mock.faltantes = [];
});

it("mantiene bloqueado el avance desde el encabezado mientras consulta y ofrece reintentar al fallar", () => {
  mock.verificacion = { estado: "consultando" };
  const vista = render(header("Arribo"));
  expect(screen.getByRole("status")).toHaveTextContent("Verificando los requisitos documentales");
  fireEvent.click(screen.getByRole("button", { name: "Avanzar" }));
  expect(mock.avance).not.toHaveBeenCalled();

  mock.verificacion = { estado: "error", reintentar: mock.reintento };
  vista.rerender(header("Arribo"));
  fireEvent.click(screen.getByRole("button", { name: "Reintentar verificación" }));
  expect(mock.reintento).toHaveBeenCalledOnce();

  mock.verificacion = undefined;
  vista.rerender(header("Arribo"));
  fireEvent.click(screen.getByRole("button", { name: "Avanzar" }));
  expect(mock.avance).toHaveBeenCalledOnce();
});

it("vuelve a comprobar la verificación al confirmar una entrega cuyo diálogo ya estaba abierto", async () => {
  const vista = render(header("Entregado"));
  fireEvent.click(screen.getByRole("button", { name: "Avanzar" }));
  expect(mock.avance).not.toHaveBeenCalled();

  mock.verificacion = { estado: "error", reintentar: mock.reintento };
  vista.rerender(header("Entregado"));
  fireEvent.click(screen.getByRole("button", { name: "Confirmar fecha de entrega" }));
  expect(mock.avance).not.toHaveBeenCalled();

  mock.verificacion = undefined;
  vista.rerender(header("Entregado"));
  fireEvent.click(screen.getByRole("button", { name: "Confirmar fecha de entrega" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Confirmar fecha de entrega" })).not.toBeInTheDocument());
  expect(mock.avance).toHaveBeenCalledExactlyOnceWith("2026-12-29");
});

it("propaga la verificación documental de la consulta al panel y al contador de la pestaña", async () => {
  mock.verificacion = { estado: "error", reintentar: mock.reintento };
  const vista = render(tabs());
  expect(await screen.findByText("Consulta pendiente")).toBeVisible();
  expect(screen.getByRole("tab", { name: "Documentos" })).toBeVisible();

  mock.verificacion = undefined;
  mock.faltantes = ["BL", "Factura"];
  vista.rerender(tabs());
  expect(screen.getByText("Requisitos consultados")).toBeVisible();
  expect(screen.getByRole("tab", { name: "Documentos 2" })).toBeVisible();
});
