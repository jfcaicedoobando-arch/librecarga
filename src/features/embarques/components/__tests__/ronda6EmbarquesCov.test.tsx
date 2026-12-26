import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Tables } from "@/types/db";
import { SelectorProveedorEntrante } from "../entrantes/SelectorProveedorEntrante";
import { PasoConfirmacionProforma } from "../proforma/PasoConfirmacionProforma";

vi.mock("@/features/embarques/hooks/useEmbarqueQueries", () => ({
  useProveedoresDelEmbarque: () => ({ data: [{ id: "prov-1", nombre: "Naviera Uno" }] }),
  useProveedoresForSelect: () => ({ data: [{ id: "prov-1", nombre: "Naviera Uno" }, { id: "prov-2", nombre: "Agente Dos" }] }),
}));

const TOTALES_VACIOS = {
  subtotal_usd: 100,
  iva_usd: 0,
  total_usd: 100,
  subtotal_mxn: 0,
  iva_mxn: 0,
  total_mxn: 0,
};

describe("Ronda 6 · cobertura embarques", () => {
  it("SelectorProveedorEntrante permite quitar el proveedor seleccionado con tamaño táctil móvil", () => {
    const onSeleccionar = vi.fn();
    const onInteract = vi.fn();
    render(
      <SelectorProveedorEntrante
        embarqueId="emb-1"
        seleccionado={{ id: "prov-1", nombre: "Naviera Uno" }}
        detectadoId={null}
        onSeleccionar={onSeleccionar}
        onInteract={onInteract}
      />,
    );
    const quitar = screen.getByRole("button", { name: /Quitar proveedor/i });
    expect(quitar).toHaveClass("min-h-11");
    fireEvent.click(quitar);
    expect(onInteract).toHaveBeenCalledTimes(1);
    expect(onSeleccionar).toHaveBeenCalledWith(null);
  });

  it("PasoConfirmacionProforma cambia Alert de warning a info cuando ya existe proformaCreada", () => {
    const { rerender } = render(
      <PasoConfirmacionProforma
        conceptosSeleccionados={[]}
        totales={TOTALES_VACIOS}
        tasaIva={0.16}
        notas=""
        pendientesIva={[]}
      />,
    );
    expect(screen.getByText(/Aún no se ha guardado nada/i)).toBeVisible();

    rerender(
      <PasoConfirmacionProforma
        conceptosSeleccionados={[]}
        totales={TOTALES_VACIOS}
        tasaIva={0.16}
        notas=""
        pendientesIva={[]}
        proformaCreada={{ numero: "PF-2026-01" } as Tables<"proformas">}
      />,
    );
    expect(screen.getByText(/Proforma PF-2026-01 creada/i)).toBeVisible();
  });
});
