/** @vitest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MovimientoBBVA } from "../../domain/conciliacionTypes";

const { ignorarMock, eliminarMock, forceNullClose } = vi.hoisted(() => ({
  ignorarMock: { mutate: vi.fn(), isPending: false },
  eliminarMock: { mutate: vi.fn(), isPending: false },
  forceNullClose: { value: false },
}));
vi.mock("@/components/shared/formDialogCloseContext", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/components/shared/formDialogCloseContext")>();
  return { ...mod, useFormDialogCerrar: () => { const real = mod.useFormDialogCerrar(); return forceNullClose.value ? null : real; } };
});

vi.mock("@/features/tesoreria/services", () => ({
  sugerirCandidatosDetalle: vi.fn().mockResolvedValue({ candidatos: [], truncado: false }),
  esMovimientoManual: () => true,
}));
vi.mock("@/hooks/shared/usePermissions", () => ({
  usePermissions: () => ({ canCapturarMovimientoBancario: true }),
}));
vi.mock("@/features/tesoreria/components/DetallePagoSheet", () => ({ DetallePagoSheet: () => null }));
vi.mock("@/features/tesoreria/components/PagosMultiples", () => ({ PagosMultiples: () => null }));
vi.mock("@/features/tesoreria/hooks", () => ({
  useSugerirCandidatos: () => ({
    data: { candidatos: [], truncado: false },
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useConciliarPago: () => ({ mutate: vi.fn(), isPending: false }),
  useIgnorarMovimiento: () => ignorarMock,
  useDesconciliar: () => ({ mutate: vi.fn(), isPending: false }),
  useEliminarMovimientoManual: () => eliminarMock,
}));

import { PanelConciliacionMovimiento } from "../PanelConciliacionMovimiento";

const movimiento: MovimientoBBVA = {
  id: "mov-manual-1",
  cuenta_bancaria_id: "cuenta-1",
  organization_id: "org-1",
  fecha: "2026-11-01",
  concepto: "Comisión manual de prueba",
  referencia: "REF-1",
  cargo: 50,
  abono: 0,
  saldo: null,
  hash_dedupe: "manual-1",
  origen: "manual",
  estado_conciliacion: "Pendiente",
  pago_factura_id: null,
  pago_factura_lote_id: null,
  pago_proveedor_id: null,
  pago_proveedor_lote_id: null,
  anticipo_proveedor_id: null,
  traspaso_id: null,
  conciliado_at: null,
  conciliado_por: null,
  motivo_ignorar: "",
  importado_en: "2026-11-01T12:00:00Z",
  importado_por: null,
  deleted_at: null,
  deleted_by: null,
};

function montar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <PanelConciliacionMovimiento movimiento={movimiento} onClose={vi.fn()} />
    </QueryClientProvider>,
  );
}

describe("PanelConciliacionMovimiento — diálogos ignorar y eliminar", () => {
  beforeEach(() => {
    ignorarMock.mutate.mockReset();
    ignorarMock.isPending = false;
    eliminarMock.mutate.mockReset();
    eliminarMock.isPending = false;
  });

  it("permite capturar motivo y cancelar el diálogo Ignorar movimiento (fallback sin contexto)", () => {
    forceNullClose.value = true;
    try {
      montar();
      fireEvent.click(screen.getByText("Otras acciones"));
      fireEvent.click(screen.getByRole("button", { name: "Ignorar movimiento" }));
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    } finally {
      forceNullClose.value = false;
    }

    fireEvent.click(screen.getByRole("button", { name: "Ignorar movimiento" }));
    const input = screen.getByLabelText("Motivo");
    fireEvent.change(input, { target: { value: "Comisión bancaria" } });
    expect(input).toHaveValue("Comisión bancaria");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Descartar" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(ignorarMock.mutate).not.toHaveBeenCalled();
  });

  it("permite abrir y cancelar la confirmación de eliminar movimiento manual", () => {
    montar();
    fireEvent.click(screen.getByText("Otras acciones"));
    fireEvent.click(screen.getByRole("button", { name: "Eliminar movimiento manual" }));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(eliminarMock.mutate).not.toHaveBeenCalled();
  });
});
