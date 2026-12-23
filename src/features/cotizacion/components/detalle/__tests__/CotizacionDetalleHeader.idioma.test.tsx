import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { makeCotizacionRow } from "@/test/fixtures/cotizacionFactory";
import { CotizacionDetalleHeader } from "../CotizacionDetalleHeader";

describe("Idioma de exportación", () => {
  it("exporta en español por defecto y permite elegir inglés", () => {
    const exportar = vi.fn();
    render(<MemoryRouter><CotizacionDetalleHeader cotizacion={makeCotizacionRow({ conceptos_venta: [{ descripcion: "Servicio", cantidad: 1, precio_unitario: 100, total: 100, moneda: "USD", unidad_medida: "Servicio", aplica_iva: false }] })}
      nombreDestinatario="Cliente sintético" onBack={vi.fn()} onExportarPdf={exportar} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Exportar PDF" }));
    expect(exportar).toHaveBeenLastCalledWith("es");
    fireEvent.click(screen.getByRole("combobox", { name: "Idioma del PDF" }));
    fireEvent.click(screen.getByRole("option", { name: "Inglés" }));
    fireEvent.click(screen.getByRole("button", { name: "Exportar PDF" }));
    expect(exportar).toHaveBeenLastCalledWith("en");
  });
});