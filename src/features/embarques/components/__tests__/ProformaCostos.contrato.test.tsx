import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";
import { makeEmbarque } from "@/test/fixtures";
import { TooltipProvider } from "@/components/ui/tooltip";
import { DialogGenerarProforma } from "../DialogGenerarProforma";
import { OrigenCostosSection } from "../OrigenCostosSection";

vi.mock("@/features/costeo/hooks/useTarifasResumen", () => ({ useTarifasResumen: () => ({ data: {} }) }));
vi.mock("@/components/shared/FormDialogShell", () => ({
  FormDialogShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/features/embarques/hooks/useNavegacionEdicionEmbarque", () => ({
  useDestinoEdicionEmbarque: () => ({ to: "/embarques" }),
}));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ canEditCostosEmbarque: false }) }));
vi.mock("@/features/embarques/hooks", () => ({
  useDialogGenerarProformaController: () => ({
    paso: "seleccion", notas: "", seleccionados: new Set(), conceptosVisibles: [], contenedores: [],
    filtroContenedor: "todos", pendientesIva: [{ id: "1" }], tasaIva: 0.16,
    totales: { subtotal_usd: 0, iva_usd: 0, total_usd: 0, subtotal_mxn: 0, iva_mxn: 0, total_mxn: 0 },
  }),
}));

it("advierte de IVA pendiente sin habilitar la edición de costos con acceso de lectura", () => {
  render(
    <MemoryRouter>
      <DialogGenerarProforma open onOpenChange={vi.fn()} embarque={makeEmbarque()} conceptosPendientes={[]} />
    </MemoryRouter>,
  );
  expect(screen.getByTestId("proforma-iva-pendiente")).toHaveTextContent(/Solicita a Operaciones/);
  expect(screen.queryByRole("button", { name: /Editar conceptos/ })).toBeNull();
});

it("muestra el monto cero de la comparación original incluso con costos posteriores", () => {
  const datos = {
    cambios: [{ concepto: "Almacenaje", monto_actual: "0.00", monto_anterior: 120 }],
    costos_refrescados: [{ concepto: "Almacenaje", monto_actual: 500 }],
  };
  render(<TooltipProvider><OrigenCostosSection tarifaIdOriginal="t1" tarifaIdAplicada="t2"
    decision="actualizada" revalidadaEn={null} deltaJsonb={datos} /></TooltipProvider>);
  expect(screen.getByText("Almacenaje")).toBeInTheDocument();
  expect(screen.getByText("0")).toBeInTheDocument();
  expect(screen.queryByText("500")).toBeNull();
});
