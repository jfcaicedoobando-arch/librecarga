import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";

const mocks = vi.hoisted(() => ({ notas: vi.fn(), timbrar: vi.fn(), cancelar: vi.fn(), tabla: {} as Record<string, (id: string) => void>, confirmar: null as null | ((motivo: string) => void) }));
vi.mock("@/features/facturacion/hooks", () => ({ usePagosFactura: () => ({ data: [] }) }));
const permisos = vi.hoisted(() => ({ role: "contador" }));
vi.mock("@/hooks/shared", () => ({ usePermissions: () => permisos }));
vi.mock("@/features/facturacion/hooks/useNotasCreditoDeFactura", () => ({ useNotasCreditoDeFactura: mocks.notas }));
vi.mock("@/features/facturacion/hooks/useNotaCreditoFacturapi", () => ({ useTimbrarNotaCredito: () => ({ mutateAsync: mocks.timbrar, isPending: false }), useCancelarNotaCredito: () => ({ mutate: mocks.cancelar }) }));
vi.mock("@/features/facturacion/hooks/useAmbienteEmision", () => ({ useAmbienteEmision: () => ({ data: "sandbox" }) }));
vi.mock("../FacturaNotasCreditoTable", () => ({ FacturaNotasCreditoTable: (p: Record<string, (id: string) => void>) => { mocks.tabla = p; return <p>NC histórica visible</p>; } }));
vi.mock("../VinculosNotaCredito", () => ({
  VinculosNotaCredito: ({ factura, nota, organizacion, cerrar }: { factura: string; nota: string; organizacion: string; cerrar: () => void }) =>
    <button type="button" onClick={cerrar}>Cerrar revisión {organizacion} {factura} {nota}</button>,
}));
vi.mock("../ClaimPendingBanner", () => ({ ClaimPendingBanner: ({ soloLectura }: { soloLectura: boolean }) => <p>{soloLectura ? "Claim en consulta" : "Claim recuperable"}</p> }));
vi.mock("../../DialogCrearNotaCredito", () => ({ DialogCrearNotaCredito: ({ open }: { open: boolean }) => open ? <p>Crear NC abierto</p> : null }));
vi.mock("../../DialogEnviarCfdi", () => ({ DialogEnviarCfdi: ({ open }: { open: boolean }) => open ? <p>Email NC abierto</p> : null }));
vi.mock("../../DialogCancelarNotaCredito", () => ({ DialogCancelarNotaCredito: ({ open, onConfirm }: { open: boolean; onConfirm: (motivo: string) => void }) => { mocks.confirmar = onConfirm; return open ? <p>Cancelar NC abierto</p> : null; } }));
import { FacturaNotasCreditoSeccion } from "../FacturaNotasCreditoSeccion";

const props: ComponentProps<typeof FacturaNotasCreditoSeccion> = { facturaId: "f1", facturaNumero: "F-1", monedaFactura: "MXN", tipoCambioFactura: 1, saldoFactura: 100, uuidFacturaOriginal: "uuid", snapshotEmision: null, canEdit: true };

describe("NC: cambio de elegibilidad con modal abierto", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    permisos.role = "contador";
    mocks.notas.mockReturnValue({ data: [{ id: "nc1", facturapi_id: "PENDING:claim" }], isLoading: false });
  });

  it("abre y cierra la revisión de la nota aplicada aun con saldo cero y la retira si se cancela", () => {
    const notas = [{ id: "nc1", estado: "Timbrada" }, { id: "nc25", estado: "Aplicada" }];
    mocks.notas.mockReturnValue({ data: notas, isLoading: false });
    const factura = <FacturaNotasCreditoSeccion {...props} organizationId="org" saldoFactura={0} />;
    const { rerender } = render(factura);
    const revision = () => screen.queryByRole("button", { name: "Cerrar revisión org f1 nc25" });
    act(() => mocks.tabla.onVinculos("nc25"));
    fireEvent.click(screen.getByRole("button", { name: "Cerrar revisión org f1 nc25" }));
    expect(revision()).toBeNull();
    act(() => mocks.tabla.onVinculos("nc25"));
    expect(revision()).toBeInTheDocument();
    mocks.notas.mockReturnValue({ data: [notas[0], { id: "nc25", estado: "Cancelada" }], isLoading: false });
    rerender(<FacturaNotasCreditoSeccion {...props} organizationId="org" saldoFactura={0} />);
    expect(revision()).toBeNull();
    expect(mocks.timbrar).not.toHaveBeenCalled();
    expect(mocks.cancelar).not.toHaveBeenCalled();
  });

  it.each(["admin", "admin_org", "contador"])("sólo ofrece revisar con acceso vigente de %s", (role) => {
    permisos.role = role;
    const { rerender } = render(<FacturaNotasCreditoSeccion {...props} organizationId="org" />);
    expect(mocks.tabla.onVinculos).toBeTypeOf("function");
    permisos.role = "operador";
    rerender(<FacturaNotasCreditoSeccion {...props} organizationId="org" />);
    expect(mocks.tabla.onVinculos).toBeUndefined();
    permisos.role = role;
    rerender(<FacturaNotasCreditoSeccion {...props} organizationId="org" soloLectura />);
    expect(mocks.tabla.onVinculos).toBeUndefined();
  });

  it("ofrece reintento ante error y conserva el vacío para una lectura exitosa", () => {
    const refetch = vi.fn();
    mocks.notas.mockReturnValue({ isError: true, isLoading: false, refetch });
    const { rerender } = render(<FacturaNotasCreditoSeccion {...props} />);
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudieron cargar las notas de crédito");
    expect(screen.queryByText("Esta factura no tiene notas de crédito.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(refetch).toHaveBeenCalledOnce();

    mocks.notas.mockReturnValue({ data: [], isError: false, isLoading: false });
    rerender(<FacturaNotasCreditoSeccion {...props} />);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("Esta factura no tiene notas de crédito.")).toBeInTheDocument();
  });
  it("retira crear/cancelar/email y bloquea mutaciones; mantiene historial y claim de lectura", () => {
    const { rerender } = render(<FacturaNotasCreditoSeccion {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Nueva" }));
    expect(screen.getByText("Crear NC abierto")).toBeTruthy();
    act(() => { mocks.tabla.onCancelar("nc1"); mocks.tabla.onEmail("nc1"); });
    expect(screen.getByText("Cancelar NC abierto")).toBeTruthy();
    expect(screen.getByText("Email NC abierto")).toBeTruthy();
    rerender(<FacturaNotasCreditoSeccion {...props} canEdit={false} soloLectura />);
    expect(screen.queryByText("Crear NC abierto")).toBeNull();
    expect(screen.queryByText("Cancelar NC abierto")).toBeNull();
    expect(screen.queryByText("Email NC abierto")).toBeNull();
    expect(screen.queryByRole("button", { name: "Nueva" })).toBeNull();
    mocks.tabla.onTimbrar("nc1");
    mocks.confirmar?.("02");
    expect(mocks.timbrar).not.toHaveBeenCalled();
    expect(mocks.cancelar).not.toHaveBeenCalled();
    expect(screen.getByText("NC histórica visible")).toBeTruthy();
    expect(screen.getByText("Claim en consulta")).toBeTruthy();
  });
  it("vigente confirma antes de timbrar una NC", async () => {
    render(<FacturaNotasCreditoSeccion {...props} />);
    act(() => { mocks.tabla.onTimbrar("nc1"); });
    expect(mocks.timbrar).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Timbrar ahora" })); });
    expect(mocks.timbrar).toHaveBeenCalledWith("nc1");
  });
});
