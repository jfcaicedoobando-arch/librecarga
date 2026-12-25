import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { FacturaCxP } from "@/features/cxp/services";
import type { DocumentoTabItem } from "@/components/shared/documento/DocumentoTabs";
import { FacturaProveedorTabs } from "../FacturaProveedorTabs";
import { PAGAR_PROVEEDOR } from "@/lib/access/permissionMatrix.finanzas";

const factura = { id: "f-qa", moneda: "MXN", saldo: 200 } as FacturaCxP;
const papel = vi.hoisted((): { role: string; permiso: boolean; piloto: boolean | null } => ({ role: "contador", permiso: true, piloto: true }));
vi.mock("@/hooks/shared/usePermissions", () => ({
  usePermissions: () => ({ role: papel.role, canPagarProveedor: papel.permiso }),
}));
vi.mock("@/hooks/shared/usePilotoBancario", () => ({ usePilotoBancario: () => papel.piloto }));
vi.mock("@/features/cxp/hooks/useConceptosCfdiFactura", () => ({ useConceptosCfdiFactura: () => ({ data: [] }) }));
vi.mock("@/features/cxp/hooks/useNotasCreditoProveedor", () => ({ useNotasCreditoFactura: () => ({ data: [] }) }));
vi.mock("@/components/shared/documento/DocumentoTabs", () => ({
  DocumentoTabs: ({ tabs }: { tabs: DocumentoTabItem[] }) => tabs.find(t => t.id === "pagos")?.content,
}));
vi.mock("@/features/cxp/components/DialogDetallePagosProveedor.sections", () => ({
  PagosTable: ({ canEdit, onEditarPago }: { canEdit: boolean; onEditarPago?: (pago: object) => void }) =>
    <button disabled={!canEdit || !onEditarPago} onClick={() => onEditarPago?.({
      id: "pago-1", fecha_pago: "2026-10-19", monto: 125, moneda: "MXN", cuenta_bancaria_id: "origen",
    })}>Editar pago</button>,
}));
vi.mock("@/features/anticipos-proveedor", () => ({
  AnticiposAplicadosSection: () => null,
  AnticipoDisponibleAviso: ({ canEdit }: { canEdit: boolean }) => <button disabled={!canEdit}>Aplicar anticipo</button>,
}));
vi.mock("@/features/cxp/components/BitacoraTesoreriaSection", () => ({ BitacoraTesoreriaSection: () => null }));
vi.mock("@/features/cxp/components/ConciliacionTesoreriaSection", () => ({ ConciliacionTesoreriaSection: () => null }));
vi.mock("@/features/cxp/components/DialogEditarPagoProveedor", () => ({ DialogEditarPagoProveedor: ({ open }: { open: boolean }) => open && <p>Editor habitual</p> }));

vi.mock("@/features/cxp/components/CorregirPagoProveedor", () => ({
  CorregirPagoProveedor: ({ cerrar }: { cerrar: () => void }) => <button onClick={cerrar}>Salir de revisión</button>,
}));

it.each([true, false])("separa la corrección bancaria del editor habitual según el piloto · %s", piloto => {
  papel.role = "tesorero";
  papel.permiso = true;
  papel.piloto = piloto;
  const consultaPagos = { isLoading: false, isError: false, isFetching: false, data: [], refetch: vi.fn() };
  render(<FacturaProveedorTabs factura={factura}
    consultaPagos={consultaPagos} canEdit onEliminarPago={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Editar pago" }));
  if (piloto) {
    expect(screen.queryByText("Editor habitual")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Salir de revisión" }));
    expect(screen.queryByText("Salir de revisión")).toBeNull();
  } else {
    expect(screen.getByText("Editor habitual")).toBeVisible();
    expect(screen.queryByText("Salir de revisión")).toBeNull();
  }
});

it.each([
  ["tesorero", true, true],
  ["admin_org", true, true],
  ["contador", false, false],
  ["auxiliar_contable", true, false],
  ["ejecutivo_cobranza", true, false],
] as const)("el permiso para capturar facturas no basta para afectar pagos · %s", (role, canEdit, esperado) => {
  papel.role = role;
  papel.permiso = PAGAR_PROVEEDOR.some(p => p === role);
  const consultaPagos = { isLoading: false, isError: false, isFetching: false, data: [], refetch: vi.fn() };
  render(<FacturaProveedorTabs factura={factura}
    consultaPagos={consultaPagos} canEdit={canEdit} onEliminarPago={vi.fn()} />);
  for (const nombre of ["Editar pago", "Aplicar anticipo"]) {
    const boton = screen.getByRole("button", { name: nombre });
    if (esperado) expect(boton).toBeEnabled();
    else expect(boton).toBeDisabled();
  }
});

it.each([["super_admin", true], ["tesorero", null]] as const)("desactiva la corrección sin rol local o sin verificar el piloto · %s", (role, piloto) => {
  papel.role = role;
  papel.permiso = true;
  papel.piloto = piloto;
  const consultaPagos = { isLoading: false, isError: false, isFetching: false, data: [], refetch: vi.fn() };
  render(<FacturaProveedorTabs factura={factura} consultaPagos={consultaPagos} canEdit onEliminarPago={vi.fn()} />);
  expect(screen.getByRole("button", { name: "Editar pago" })).toBeDisabled();
});
