import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import FacturaProveedorDetalle from "../FacturaProveedorDetalle";

const h = vi.hoisted(() => ({
  detalle: vi.fn(), pagos: vi.fn(), permisos: vi.fn(), eliminar: vi.fn(), dialogos: vi.fn(),
}));
vi.mock("@/hooks/shared", () => ({ usePermissions: h.permisos, useDocumentTitle: vi.fn() }));
vi.mock("@/lib/contexts/BreadcrumbContext", () => ({ useRegisterBreadcrumbLabel: vi.fn() }));
vi.mock("@/features/cxp/hooks", () => ({
  usePagosProveedor: h.pagos, useEliminarPagoProveedor: vi.fn(),
  useEliminarFacturaProveedor: () => ({ mutateAsync: h.eliminar }),
}));
vi.mock("@/features/cxp/hooks/useFacturaProveedor", () => ({ useFacturaProveedor: h.detalle }));
vi.mock("@/features/cxp/hooks/useCerrarFacturaSinPago", () => ({ useCerrarFacturaProveedorSinPago: vi.fn() }));
vi.mock("@/features/cxp/hooks/useSodAprobacion", () => ({ useSodAprobacion: () => ({ motivoBloqueo: vi.fn() }) }));
vi.mock("@/features/cxp/hooks/useCancelarFacturaProveedor", () => ({ useCancelarFacturaProveedor: vi.fn() }));
vi.mock("@/features/cxp/components/DialogDetallePagosProveedor.flags", () => ({ computeFacturaFlags: vi.fn() }));
vi.mock("@/features/cxp/components/DialogDetallePagosProveedor.actionbar", () => ({
  StatusActionBar: ({ onEliminar }: { onEliminar: () => void }) => <button onClick={onEliminar}>Eliminar</button>,
}));
vi.mock("@/features/cxp/components/HistorialFacturaSection", () => ({ HistorialFacturaSection: () => null }));
vi.mock("@/features/cxp/components/detalle/FacturaProveedorTabs", () => ({ FacturaProveedorTabs: () => null }));
vi.mock("@/features/cxp/components/detalle/FacturaProveedorDialogs", () => ({
  FacturaProveedorDialogs: (props: { pagos?: unknown; eliminarOpen: boolean; onConfirmEliminar: () => void }) => {
    h.dialogos(props.pagos);
    return props.eliminarOpen ? <button onClick={props.onConfirmEliminar}>Confirmar baja</button> : null;
  },
}));
vi.mock("../../components/detalle/ReasignarFactura", () => ({
  ReasignarFactura: ({ solicitud }: { solicitud: string | null }) => <p>{solicitud ?? "Reasignar embarque"}</p>,
}));
vi.mock("@/features/contabilidad", () => ({ InvoiceStatus: () => null }));
vi.mock("@/components/shared/PageContainer", () => ({ PageContainer: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/shared/skeletons", () => ({ DetailSkeleton: () => <span>Cargando factura</span> }));
vi.mock("@/components/shared/DetailNotFound", () => ({ DetailNotFound: ({ title }: { title: string }) => <p>{title}</p> }));
vi.mock("@/components/empty/ErrorStateInline", () => ({
  ErrorStateInline: ({ onRetry }: { onRetry: () => void }) => <button onClick={onRetry}>Reintentar</button>,
}));

const factura = {
  id: "fp", proveedor_nombre: "Agente", folio_interno: "FP-090095", folio_proveedor: "H001",
  embarque_id: "emb", embarque_expediente: "ELIMP90210", fecha_emision: "2026-05-01",
  moneda: "USD", estado: "Pagada", estado_aprobacion: "aprobada", pagado: 4303, saldo: 0, total: 4303, notas_credito: 0,
};
const ajuste = { id: "p", monto_en_moneda_factura: 4303, es_ajuste: true };

function mostrar(busqueda = "") {
  render(<MemoryRouter initialEntries={["/compras/facturas/fp" + busqueda]}>
    <Routes>
      <Route path="/compras/facturas/:id" element={<FacturaProveedorDetalle />} />
      <Route path="/compras/facturas" element={<p>Lista de compras</p>} />
    </Routes>
  </MemoryRouter>);
}

beforeEach(() => {
  vi.clearAllMocks();
  h.permisos.mockReturnValue({ role: "contador", canAprobarFacturaProveedor: true });
  h.detalle.mockReturnValue({ data: factura });
  h.pagos.mockReturnValue({ data: [ajuste] });
});

it("presenta el ajuste y permite revisar una reasignación manual con el rol de aprobación", () => {
  mostrar();
  expect(screen.getByText("Liquidada por ajuste histórico")).toBeVisible();
  expect(screen.getByText("Reasignar embarque")).toBeVisible();
  expect(h.dialogos).toHaveBeenCalledWith([ajuste]);
});

it("si los pagos fallan, no presenta datos anteriores como un ajuste confirmado", () => {
  h.pagos.mockReturnValue({ isError: true, data: [ajuste] });
  mostrar();
  expect(screen.queryByText("Liquidada por ajuste histórico")).toBeNull();
  expect(screen.queryByText("Reasignar embarque")).toBeNull();
  expect(h.dialogos).toHaveBeenCalledWith(undefined);
});

it("permite revisar el estado de una propuesta aunque ya no se pueda iniciar otra", () => {
  h.pagos.mockReturnValue({ data: [] });
  mostrar("?ag06=propuesta-actual");
  expect(screen.getByText("propuesta-actual")).toBeVisible();
});

it("el enlace no habilita al rol de tesorería", () => {
  h.permisos.mockReturnValue({ role: "tesorero", canAprobarFacturaProveedor: false });
  mostrar("?ag06=propuesta-actual");
  expect(screen.queryByText("propuesta-actual")).toBeNull();
});

it("al confirmar la baja usa la factura abierta y vuelve a la lista", async () => {
  h.eliminar.mockResolvedValueOnce(undefined);
  mostrar();
  fireEvent.click(screen.getByRole("button", { name: "Eliminar" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirmar baja" }));
  expect(h.eliminar).toHaveBeenCalledWith("fp");
  expect(await screen.findByText("Lista de compras")).toBeVisible();
});

it("conserva la recuperación del detalle cuando la consulta falla", () => {
  const refetch = vi.fn();
  h.detalle.mockReturnValue({ error: new Error("lectura"), refetch });
  mostrar();
  fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
  expect(refetch).toHaveBeenCalledOnce();
});

it.each([[{ isLoading: true }, "Cargando factura"], [{ data: null }, "Factura de proveedor no encontrada"]])(
  "oculta las acciones hasta que la factura esté disponible %s", (resultado, mensaje) => {
    h.detalle.mockReturnValue(resultado);
    mostrar();
    expect(screen.getByText(mensaje)).toBeVisible();
    expect(screen.queryByText("Reasignar embarque")).toBeNull();
  },
);
