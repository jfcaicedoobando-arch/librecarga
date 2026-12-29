import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { createWrapper } from "@/test/utils/queryWrapper";
import { PropuestaFacturaBuzon } from "../PropuestaFacturaBuzon";
import { DialogNuevaFacturaProveedor } from "@/features/cxp/components/DialogNuevaFacturaProveedor";

const m = vi.hoisted(() => ({
  rpc: vi.fn(), crear: vi.fn(), marcar: vi.fn(), documentos: vi.fn(), pdf: vi.fn(), copiar: vi.fn(),
  validar: vi.fn(), duplicado: vi.fn(), error: vi.fn(), partidas: vi.fn(), prevalidar: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: m.rpc } }));
vi.mock("@/features/cxp", () => import("@/features/cxp/components/DialogNuevaFacturaProveedor"));
vi.mock("@/features/cxp/hooks", () => import("@/features/cxp/hooks/useNuevaFacturaProveedorForm"));
vi.mock("@/features/cxp/services/facturasEntrantes", () => ({ listarFacturasEntrantesPorEmbarque: m.documentos }));
vi.mock("@/features/cxp/services", async () => ({
  ...await import("@/features/cxp/services/propuestaFacturaBuzon"),
  validarCapturaEntrante: m.validar, mapearConceptosSugeridos: () => [], buscarFacturaDuplicadaFolio: m.duplicado,
  insertarConceptosCfdi: m.partidas, crearAjustesFacturaProveedor: async () => ({ ajustesCreados: 0 }),
}));
vi.mock("@/features/cxp/hooks/useFacturaProveedorMutations", () => ({ useCrearFacturaProveedor: () => ({ mutateAsync: m.crear }) }));
vi.mock("@/features/cxp/hooks/useFacturasEntrantes", () => ({ useCapturarFacturaEntrante: () => ({ mutateAsync: m.marcar }) }));
vi.mock("@/features/cxp/services/copiarArchivosEntrante", () => ({ copiarArchivosEntranteAFactura: m.copiar }));
vi.mock("@/features/cxp/services/prevalidarVinculosCosto", () => ({ prevalidarVinculosCosto: m.prevalidar }));
vi.mock("@/features/cxp/components/VincularEmbarqueSection", () => ({ VincularEmbarqueSection: () => null }));
vi.mock("@/features/anticipos-proveedor", () => ({ AvisoAnticipoEmbarque: () => null }));
vi.mock("@/features/proveedor/hooks", () => ({ useProveedoresLite: () => ({ data: [] }) }));
vi.mock("@/features/embarques/services/costosConFactura", () => ({ fetchCostosConFactura: async () => new Set() }));
vi.mock("@/features/catalogos/hooks/useTcDofPorFecha", () => ({ useTcDofPorFecha: () => ({ data: null }) }));
vi.mock("@/features/presupuesto/hooks", () => ({ usePresupuestoCategorias: () => ({
  data: [{ id: "80000000-0000-4000-8000-000000000001", tipo_contable: "CostoDirectoEmbarque", nombre: "Costo directo" }],
}) }));
vi.mock("@/hooks/shared", () => ({
  usePermissions: () => ({ canCapturarFacturaProveedor: true }), useOrgFilter: () => ({ organizationId: "org" }),
}));
vi.mock("@/hooks/shared/useOrgActiva", () => ({ useOrgActiva: () => ({ organizationId: "org" }) }));
vi.mock("@/lib/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "usuario" } }) }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifyError: m.error, notifyWarning: vi.fn(), notifySuccess: vi.fn() }));

const uuid = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const datos = {
  entrante: uuid(1), proveedor: uuid(2), embarque: uuid(3), costo: uuid(4), folio: "DN-EJEMPLO",
  fecha: "2026-06-01", importe: 195.75, tipoCambio: 17.8123, moneda: "USD", motivo: "Documento revisado",
};
const propuesta = {
  id: uuid(5), accion: "factura_proveedor", estado: "pendiente", version: "a".repeat(64),
  datos, resumen: { concepto: "Flete" },
};
const entrada = {
  id: datos.entrante, archivo_path: "doc/flete.pdf", nombre_archivo: "flete.pdf", estado: "por_capturar",
  proveedor_id: datos.proveedor, embarque_id: datos.embarque, organization_id: "org",
  proveedores: { nombre: "Agente demo" }, embarques: { expediente: "EXP-001" }, created_at: "2026-06-01T12:00:00Z",
};

function mostrar(id = propuesta.id) {
  const router = createMemoryRouter([
    { path: "/compras/buzon", element: <PropuestaFacturaBuzon abrirArchivo={m.pdf} /> },
  ], { initialEntries: ["/compras/buzon?ag06=" + id] });
  return render(<TooltipProvider><RouterProvider router={router} /></TooltipProvider>, { wrapper: createWrapper() });
}

async function pulsar(name: string) {
  const button = await screen.findByRole("button", { name });
  await act(async () => { fireEvent.click(button); });
}
async function revisar() {
  await pulsar("Revisar captura");
  expect(await screen.findByText("PDF extranjero")).toBeVisible();
  expect(await screen.findByDisplayValue("Flete")).toBeInTheDocument();
  await pulsar("Continuar");
  expect(screen.getByDisplayValue("DN-EJEMPLO")).toBeInTheDocument();
  expect(screen.getByDisplayValue("17.8123")).toBeInTheDocument();
  await pulsar("Continuar");
  expect(await screen.findByText(/La propuesta MCP incluye/)).toBeVisible();
  expect(m.crear).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.resetAllMocks();
  m.documentos.mockResolvedValue([entrada]);
  m.validar.mockResolvedValue({ ok: true });
  m.duplicado.mockResolvedValue(null);
  m.crear.mockResolvedValue({ id: uuid(6) });
  m.rpc.mockResolvedValue({ data: propuesta, error: null });
});

describe("Buzón de proveedor con propuesta MCP", () => {
  it("la captura manual conserva su asistente sin consultar ni autorizar una propuesta", () => {
    const router = createMemoryRouter([
      { path: "/", element: <DialogNuevaFacturaProveedor open onOpenChange={vi.fn()} /> },
    ]);
    render(<TooltipProvider><RouterProvider router={router} /></TooltipProvider>, { wrapper: createWrapper() });
    expect(screen.getByRole("dialog", { name: /Capturar factura de proveedor/ })).toBeVisible();
    expect(screen.getByText(/Registra la factura recibida/)).toBeVisible();
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("revalida, crea una vez y reintenta sólo el acuse después de un fallo", async () => {
    m.rpc.mockResolvedValueOnce({ data: propuesta }).mockResolvedValueOnce({ data: propuesta })
      .mockResolvedValueOnce({ error: { message: "offline" } });
    mostrar();
    await pulsar("Ver PDF");
    expect(m.pdf).toHaveBeenCalledWith("doc/flete.pdf", "flete.pdf");
    await revisar();
    await pulsar("Autorizar captura");
    expect(await screen.findByText(/Sólo falta confirmar el acuse/)).toBeVisible();
    await pulsar("Registrar acuse");
    expect(await screen.findByText(/captura · registrada/)).toBeVisible();
    expect(screen.getByRole("link", { name: "Ver factura capturada" })).toHaveAttribute("href", "/compras/facturas/" + uuid(6));
    expect(m.crear).toHaveBeenCalledTimes(1);
    expect(m.crear).toHaveBeenCalledWith(expect.objectContaining({
      proveedor_id: datos.proveedor, embarque_id: datos.embarque, folio_proveedor: datos.folio,
      tipo_cambio_usd: datos.tipoCambio, total: datos.importe, fecha_emision: datos.fecha, moneda: datos.moneda,
      vinculosAtomicos: [expect.objectContaining({ concepto_costo_id: datos.costo, monto: datos.importe })],
    }));
    expect(m.prevalidar).toHaveBeenCalledOnce();
    expect(m.marcar).toHaveBeenCalledExactlyOnceWith({ id: entrada.id, facturaId: uuid(6) });
    expect(m.copiar).toHaveBeenCalledOnce();
    expect(m.rpc.mock.calls.map(([, p]) => p.p_accion)).toEqual(["detalle", "detalle", "aprobar", "aprobar"]);
    expect(m.rpc.mock.calls[3][1]).toMatchObject({ p_factura: uuid(6), p_version: propuesta.version });
  });

  it("si vence mientras se revisa el PDF no crea factura ni da acuse", async () => {
    mostrar();
    await revisar();
    m.rpc.mockResolvedValueOnce({ data: { ...propuesta, estado: "vencida" } });
    await pulsar("Autorizar captura");
    await waitFor(() => expect(m.error).toHaveBeenCalled());
    expect(m.crear).not.toHaveBeenCalled();
    expect(m.marcar).not.toHaveBeenCalled();
    expect(m.rpc.mock.calls.map(([, p]) => p.p_accion)).toEqual(["detalle", "detalle"]);
  });

  it("rechaza únicamente después de confirmar y deja el PDF pendiente", async () => {
    mostrar();
    await pulsar("Rechazar propuesta");
    const modal = await screen.findByRole("alertdialog");
    expect(m.rpc).toHaveBeenCalledOnce();
    fireEvent.click(within(modal).getByRole("button", { name: "Rechazar propuesta" }));
    expect(await screen.findByText(/captura · rechazada/)).toBeVisible();
    expect(m.rpc.mock.calls[1][1]).toMatchObject({ p_accion: "rechazar", p_factura: null });
    expect(m.crear).not.toHaveBeenCalled();
    expect(m.marcar).not.toHaveBeenCalled();
  });

  it("recupera el acuse de una factura existente sin abrir el asistente", async () => {
    m.rpc.mockRejectedValueOnce(new Error("sin red")).mockResolvedValueOnce({ data: { ...propuesta, facturaId: uuid(6) } });
    mostrar();
    await pulsar("Reintentar");
    await pulsar("Registrar acuse");
    expect(await screen.findByText(/captura · registrada/)).toBeVisible();
    expect(m.documentos).not.toHaveBeenCalled();
    expect(m.validar).not.toHaveBeenCalled();
    expect(m.crear).not.toHaveBeenCalled();
  });

  it("no consulta un enlace inválido", () => {
    mostrar("no-uuid");
    expect(screen.getByRole("alert")).toHaveTextContent("Enlace de propuesta inválido");
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("tras un rechazo no confirmado permite volver a consultar sin crear la factura", async () => {
    mostrar();
    await pulsar("Rechazar propuesta");
    const modal = await screen.findByRole("alertdialog");
    m.rpc.mockResolvedValueOnce({ error: { message: "MCP_REVISAR" } });
    fireEvent.click(within(modal).getByRole("button", { name: "Rechazar propuesta" }));
    expect(await screen.findByText(/No se pudo verificar el rechazo/)).toBeVisible();
    await waitFor(() => expect(screen.getByRole("button", { name: "Revisar captura" })).toBeEnabled());
    m.rpc.mockResolvedValue({ data: { ...propuesta, estado: "rechazada" } });
    await pulsar("Volver a consultar");
    expect(await screen.findByText(/captura · rechazada/)).toBeVisible();
    expect(m.crear).not.toHaveBeenCalled();
  });
});
