import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TcPagoField } from "../TcPagoField";

const tasa = { fecha: "2026-08-20", exacto: true, usdMxn: 17.0638, publicacionUsd: "2026-08-19" };

describe("Tasa de pago a proveedor", () => {
  it("distingue los dos días y permite aceptar explícitamente la sugerencia USD", () => {
    const aplicar = vi.fn();
    const props = { setTc: vi.fn(), moneda: "USD", aplicarTcDof: aplicar, tcDof: { ...tasa, monedaAplicable: "USD" } };
    const { rerender } = render(<TcPagoField {...props} tc="18" />);
    expect(screen.getByText(/Publicación DOF del 19\/08\/2026 para 20\/08\/2026/)).toHaveTextContent("17.0638");
    fireEvent.click(screen.getByRole("button", { name: "Usar tasa del catálogo" }));
    expect(aplicar).toHaveBeenCalledOnce();
    rerender(<TcPagoField {...props} tc="17.0638" />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("identifica la captura manual y nunca usa USD en lugar de EUR", () => {
    const props = { setTc: vi.fn(), tc: "17", aplicarTcDof: vi.fn() };
    const { rerender } = render(<TcPagoField {...props} moneda="USD" tcDof={{ ...tasa, fuente: "manual" }} />);
    expect(screen.getByText(/Captura manual del catálogo/)).toHaveTextContent("17.0638");
    rerender(<TcPagoField {...props} moneda="EUR" tcDof={{ ...tasa, monedaAplicable: "EUR" }} />);
    expect(screen.getByText(/TC del catálogo/)).toHaveTextContent("sin publicar");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByText(/Publicación DOF/)).not.toBeInTheDocument();
  });
});