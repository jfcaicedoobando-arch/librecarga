import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TraspasoSaldoOrigen } from "../TraspasoSaldoOrigen";
import { useSaldoTraspaso } from "@/features/tesoreria/hooks/useSaldoTraspaso";
const query = vi.hoisted(() => ({ data: [{ id: "banorte", moneda: "MXN", saldo: 966.13 }, { id: "usd", moneda: "USD", saldo: 100 }], isLoading: false, isError: false, refetch: vi.fn() }));
vi.mock("@/features/tesoreria/hooks/useTesoreriaCuentas", () => ({ useSaldosCuentas: () => query }));

function Proyeccion({ cuentaId, moneda, cargo }: { cuentaId: string; moneda: string; cargo: number }) {
  const saldo = useSaldoTraspaso({ id: cuentaId, moneda }, cargo);
  return <TraspasoSaldoOrigen saldo={saldo} moneda={moneda} />;
}

describe("Proyección de saldo en origen", () => {
  it.each([[900, "66.13", false], [966.13, "0.00", false], [1025, "-58.87", true]])(
    "proyecta cargo con comisión %s y avisa si rebasa el saldo", (cargo, saldo, aviso) => {
      render(<Proyeccion cuentaId="banorte" moneda="MXN" cargo={cargo} />);
      expect(screen.getByText(/Saldo actual/)).toHaveTextContent("966.13");
      expect(screen.getByText(/Saldo proyectado después/)).toHaveTextContent(saldo);
      expect(!!screen.queryByRole("alert")).toBe(aviso);
    },
  );
  it("cambiar origen utiliza el saldo y moneda de la cuenta elegida", () => {
    const { rerender } = render(<Proyeccion cuentaId="banorte" moneda="MXN" cargo={1025} />);
    rerender(<Proyeccion cuentaId="usd" moneda="USD" cargo={20} />);
    expect(screen.getByText(/Saldo actual/)).toHaveTextContent("USD 100.00");
    expect(screen.getByText(/Saldo proyectado después/)).toHaveTextContent("USD 80.00");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
  it("si falló la actualización no utiliza saldos de otra cuenta y ofrece reintentar", () => {
    query.isError = true;
    render(<Proyeccion cuentaId="no-disponible" moneda="MXN" cargo={20} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Saldo no disponible");
    expect(screen.queryByText(/Saldo proyectado después/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Actualizar saldo" }));
    expect(query.refetch).toHaveBeenCalledOnce(); query.isError = false;
  });
});
