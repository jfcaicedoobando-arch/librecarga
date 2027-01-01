import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { queryKeys } from "@/lib/query";
import { RepYaTimbradoError } from "@/features/facturacion/services/repFacturapi";
import { TimbradoRecuperacionError } from "@/features/facturacion/services/timbradoRecuperacion";
import type { PagoRow } from "../FacturaPagosTabla";

const mocks = vi.hoisted(() => ({
  timbrar: vi.fn().mockResolvedValue(undefined),
  consultar: vi.fn(),
  recuperar: vi.fn(),
  permisos: vi.fn(),
  info: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock("@/features/facturacion/hooks", () => ({ useTimbrarRep: () => ({ mutate: mocks.timbrar, mutateAsync: mocks.timbrar, isPending: false }) }));
vi.mock("@/features/facturacion/hooks/useAmbienteEmision", () => ({ useAmbienteEmision: () => ({ data: "test" }) }));
vi.mock("@/features/facturacion/hooks/useConsultarRep", () => ({ useConsultarRep: () => ({ mutate: mocks.consultar, isPending: false }) }));
vi.mock("@/components/shared/Hint", () => ({ Hint: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock("@/features/facturacion/components/FacturaDownloadButton", () => ({ FacturaDownloadButton: ({ kind }: { kind: string }) => <button>Descargar {kind}</button> }));
vi.mock("@/components/shared/DataTable", () => ({ defineColumns: (columns: unknown) => columns }));
vi.mock("@/components/shared/dataTable/ResponsiveDataTable", () => ({ ResponsiveDataTable: ({ columns, data, mobileCard }: { columns: { id: string; cell: (ctx: { row: { original: PagoRow } }) => ReactNode }[]; data: PagoRow[]; mobileCard: (p: PagoRow) => ReactNode }) => <><section aria-label="Desktop">{columns.find((c) => c.id === "rep")!.cell({ row: { original: data[0] } })}{columns.find((c) => c.id === "acciones")?.cell({ row: { original: data[0] } })}</section><section aria-label="Móvil">{mobileCard(data[0])}</section></> }));
vi.mock("@/features/facturacion/services/claimPending", () => ({ recuperarClaimRep: mocks.recuperar }));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: mocks.permisos }));
vi.mock("@/lib/ui/appFeedback", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/ui/appFeedback")>(),
  notifyInfo: mocks.info, notifySuccess: mocks.success, notifyError: mocks.error,
}));
import { FacturaPagosTabla } from "../FacturaPagosTabla";

const pago = (estado: string, cancellationStatus?: string): PagoRow => ({ id: "p1", fecha_pago: "2026-10-03", monto: 50, monto_aplicado_factura: 50, moneda: "MXN", forma_pago: "03", estado_rep: estado, serie_rep: "P", folio_rep: 1, rep_cancellation_status: cancellationStatus });
function tabla(estado: string, soloLectura: boolean, cancellationStatus?: string, onEliminar = vi.fn(), campos?: Partial<PagoRow>) {
  return <FacturaPagosTabla pagos={[{ ...pago(estado, cancellationStatus), ...campos }]} facturaId="f1" moneda="MXN" canEdit soloLectura={soloLectura} onEliminar={onEliminar} onCancelarRep={vi.fn()} onPreviewRep={vi.fn()} />;
}

const reserva = { facturapi_rep_id: "PENDING:claim", facturapi_rep_claim_at: "2026-10-03T12:00:00Z" };

function vistaRecuperacion(estado: string, campos: Partial<PagoRow> = reserva, soloLectura = false) {
  const qc = new QueryClient();
  const invalidar = vi.spyOn(qc, "invalidateQueries");
  const vista = (datos = campos, lectura = soloLectura) => (
    <QueryClientProvider client={qc}>{tabla(estado, lectura, undefined, vi.fn(), datos)}</QueryClientProvider>
  );
  return { ...render(vista()), vista, invalidar };
}

describe("REP: vigencia propagada por tabla y tarjeta móvil", () => {
  beforeEach(() => vi.clearAllMocks());
  it.each([["Error", undefined, "Reintentar timbrado del REP"], ["Cancelado", undefined, "Re-timbrar REP (el cancelado queda archivado como antecedente)"], ["Timbrado", "verifying", "Actualizar estado ante el SAT"]])("%s queda sólo lectura al darse de baja", (estado, cancellationStatus, label) => {
    const { rerender } = render(tabla(estado!, false, cancellationStatus));
    expect(screen.getAllByRole("button", { name: label })).toHaveLength(2);
    rerender(tabla(estado!, true, cancellationStatus));
    expect(screen.queryByRole("button", { name: label })).toBeNull();
    expect(mocks.timbrar).not.toHaveBeenCalled();
    expect(mocks.consultar).not.toHaveBeenCalled();
  });
  it("vigente conserva el permiso previo para reintentar REP", async () => {
    render(tabla("Error", false));
    fireEvent.click(screen.getAllByRole("button", { name: "Reintentar timbrado del REP" })[0]);
    fireEvent.click(await screen.findByRole("button", { name: "Timbrar REP" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Timbrar REP$/ })).toBeNull());
    expect(mocks.timbrar).toHaveBeenCalledWith("p1");
  });
  it("de baja conserva preview y PDF/XML históricos en ambos tamaños", () => {
    render(tabla("Timbrado", true));
    expect(screen.getAllByRole("button", { name: "Previsualizar PDF del REP" })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Descargar pdf" })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Descargar xml" })).toHaveLength(2);
  });
  it("permite eliminar pago sin REP vivo y actualizar estado SAT cuando está en trámite", async () => {
    const onEliminar = vi.fn();
    const { rerender } = render(tabla("Pendiente", false, undefined, onEliminar));
    fireEvent.keyDown(screen.getAllByRole("button", { name: "Más acciones del pago" })[0], { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Eliminar pago" }));
    expect(onEliminar).toHaveBeenCalledWith("p1");
    rerender(tabla("Timbrado", false, "verifying", onEliminar));
    fireEvent.click(screen.getAllByRole("button", { name: "Actualizar estado ante el SAT" })[0]);
    expect(mocks.consultar).toHaveBeenCalledWith("p1");
  });
});

describe("REP: verificar un timbrado antes de repetirlo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.recuperar.mockReset();
    mocks.permisos.mockReturnValue({ canEmitirFactura: true, role: "contador" });
  });

  it("ofrece recuperar el mismo pago en ambas vistas aunque tenga UUID cancelado", async () => {
    mocks.recuperar.mockResolvedValueOnce({ outcome: "promovido" });
    const campos = { ...reserva, uuid_rep: "uuid-del-rep-cancelado" };
    const { invalidar } = vistaRecuperacion("Cancelado", campos);
    const acciones = screen.getAllByRole("button", { name: "Verificar y recuperar" });
    expect(acciones).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /timbrar REP/ })).toBeNull();
    fireEvent.click(acciones[0]);
    await waitFor(() => expect(mocks.success).toHaveBeenCalledWith(undefined, { title: "REP recuperado de Facturapi" }));
    expect(mocks.recuperar).toHaveBeenCalledExactlyOnceWith("p1");
    expect(invalidar).toHaveBeenCalledWith({ queryKey: queryKeys.facturas.pagos("f1") });
    expect(mocks.timbrar).not.toHaveBeenCalled();
  });

  it("un resultado pendiente mantiene la reserva y refresca el historial", async () => {
    mocks.recuperar.mockResolvedValueOnce({ outcome: "timbrado_pendiente" });
    const { invalidar } = vistaRecuperacion("Error");
    fireEvent.click(within(screen.getByRole("region", { name: "Móvil" })).getByRole("button", { name: "Verificar y recuperar" }));
    await waitFor(() => expect(mocks.info).toHaveBeenCalledWith(undefined, { title: expect.stringContaining("aún está procesando") }));
    expect(invalidar).toHaveBeenCalledWith({ queryKey: queryKeys.facturas.pagos("f1") });
    expect(screen.queryByRole("button", { name: /Reintentar timbrado/ })).toBeNull();
    expect(mocks.timbrar).not.toHaveBeenCalled();
  });

  it("oculta la acción al carecer de permiso fiscal o en solo lectura", () => {
    mocks.permisos.mockReturnValue({ canEmitirFactura: false, role: "tesorero" });
    const { rerender, vista } = vistaRecuperacion("Error");
    expect(screen.getAllByText("REP por verificar")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Verificar y recuperar" })).toBeNull();
    mocks.permisos.mockReturnValue({ canEmitirFactura: true, role: "contador" });
    rerender(vista(reserva, true));
    expect(screen.queryByRole("button", { name: "Verificar y recuperar" })).toBeNull();
    expect(mocks.recuperar).not.toHaveBeenCalled();
  });

  it("espera el plazo de recuperación de una reserva reciente", () => {
    vistaRecuperacion("Pendiente", { ...reserva, facturapi_rep_claim_at: new Date().toISOString() });
    const boton = within(screen.getByRole("region", { name: "Desktop" })).getByRole("button", { name: "Verificar y recuperar" });
    expect(boton).toBeDisabled();
    fireEvent.click(boton);
    expect(mocks.recuperar).not.toHaveBeenCalled();
  });

  it("respeta el plazo del servidor aunque la pantalla ya ofrezca verificar", async () => {
    mocks.recuperar.mockResolvedValueOnce({ outcome: "too_early", edad_minutos: 1 });
    vistaRecuperacion("Error", { facturapi_rep_id: reserva.facturapi_rep_id });
    const boton = within(screen.getByRole("region", { name: "Desktop" })).getByRole("button", { name: "Verificar y recuperar" });
    fireEvent.click(boton);
    await waitFor(() => expect(mocks.info).toHaveBeenCalledWith(undefined, { title: expect.stringContaining("tres minutos") }));
    expect(boton).toBeDisabled();
    expect(mocks.timbrar).not.toHaveBeenCalled();
  });

  it("permite retimbrar únicamente tras una liberación confirmada y el refresco del pago", async () => {
    mocks.recuperar.mockResolvedValueOnce({ outcome: "liberado" });
    const { rerender, vista } = vistaRecuperacion("Cancelado");
    fireEvent.click(screen.getAllByRole("button", { name: "Verificar y recuperar" })[0]);
    await waitFor(() => expect(mocks.success).toHaveBeenCalledWith(undefined, { title: expect.stringContaining("Verificación completa") }));
    expect(screen.queryByRole("button", { name: /Re-timbrar REP/ })).toBeNull();
    rerender(vista({ facturapi_rep_id: null, facturapi_rep_claim_at: null }));
    expect(screen.getAllByRole("button", { name: /Re-timbrar REP/ })).toHaveLength(2);
    expect(mocks.timbrar).not.toHaveBeenCalled();
  });

  it("un fallo técnico de recuperación conserva el bloqueo y refresca el historial", async () => {
    mocks.recuperar.mockRejectedValueOnce(new Error("Error técnico conservado"));
    const { invalidar } = vistaRecuperacion("Error");
    fireEvent.click(screen.getAllByRole("button", { name: "Verificar y recuperar" })[0]);
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith(undefined, expect.objectContaining({
      title: "No se pudo verificar el REP",
    })));
    expect(invalidar).toHaveBeenCalledWith({ queryKey: queryKeys.facturas.pagos("f1") });
    expect(screen.queryByRole("button", { name: /Reintentar timbrado/ })).toBeNull();
  });

  it.each([
    ["falla el guardado de un intento", new TimbradoRecuperacionError("db_update_failed")],
    ["la pantalla estaba desactualizada", new RepYaTimbradoError("Existe una reserva", true)],
  ])("cambia inmediatamente a recuperación si %s", async (_escenario, error) => {
    mocks.timbrar.mockRejectedValueOnce(error);
    vistaRecuperacion("Error", {});
    const desktop = within(screen.getByRole("region", { name: "Desktop" }));
    fireEvent.click(desktop.getByRole("button", { name: "Reintentar timbrado del REP" }));
    fireEvent.click(await screen.findByRole("button", { name: "Timbrar REP" }));
    expect(await desktop.findByRole("button", { name: "Verificar y recuperar" })).toBeEnabled();
    expect(desktop.queryByRole("button", { name: "Reintentar timbrado del REP" })).toBeNull();
    expect(mocks.timbrar).toHaveBeenCalledExactlyOnceWith("p1");
    expect(mocks.recuperar).not.toHaveBeenCalled();
  });
});
