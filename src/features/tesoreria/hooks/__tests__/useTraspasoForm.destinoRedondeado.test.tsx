import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import type { Tables } from "@/integrations/supabase/types";

vi.mock("@/features/catalogos/hooks/useTcDofPorFecha", () => ({
  useTcDofPorFecha: () => ({ data: null }),
}));

import { useTraspasoForm } from "../useTraspasoForm";
import { TraspasoConversion } from "../../routes/_sections/TraspasoConversion";
import { calcularMontoDestinoTraspaso } from "../../domain/traspasoForm";
import { resumenTraspaso } from "../../domain/traspasoResumen";

const cuentas = [
  { id: "mxn", moneda: "MXN", activa: true },
  { id: "usd", moneda: "USD", activa: true },
] as unknown as Tables<"cuentas_bancarias">[];

function preparar(monto: number, origen = "mxn", destino = "usd") {
  const hook = renderHook(() => useTraspasoForm(true, cuentas));
  act(() => {
    hook.result.current.setField("origenId", origen);
    hook.result.current.setField("destinoId", destino);
    hook.result.current.setField("montoOrigen", monto);
  });
  act(() => hook.result.current.setField("tcQuote", 18.1903));
  return hook;
}

function ConversionUsd({ monto }: { monto: number }) {
  const [tasa, setTasa] = useState(0);
  const montoDestino = calcularMontoDestinoTraspaso(monto, tasa);
  return (
    <TraspasoConversion
      saldo={{ saldo: 100_000, proyectado: 100_000 - monto, cargando: false, isError: false,
        insuficiente: false, bloqueado: false, actualizar: vi.fn() }}
      importes={resumenTraspaso({ montoOrigen: monto, montoDestino, comision: 0 })}
      monedaOrigen="USD"
      monedaDestino="MXN"
      mismoMoneda={false}
      par={{ base: "USD", quote: "MXN" }}
      tcQuote={tasa}
      fechaTcDof={null}
      onTcQuoteChange={setTasa}
    />
  );
}

describe("59 · importe destino a centavos", () => {
  it("MXN0.01 a USD muestra cero y explica el redondeo antes del envío", () => {
    const { result } = preparar(0.01);
    expect(result.current.montoDestino).toBe(0);
    expect(result.current.error).toMatch(/destino.*0\.00.*redondeo/i);
  });

  it("al aumentar el importe permite el primer centavo destino y revalida al reducirlo", () => {
    const { result } = preparar(0.01);
    act(() => result.current.setField("montoOrigen", 0.10));
    expect(result.current.montoDestino).toBe(0.01);
    expect(result.current.error).toBeNull();
    act(() => result.current.setField("montoOrigen", 0.01));
    expect(result.current.error).toMatch(/destino.*0\.00.*redondeo/i);
  });

  it("revalida también al modificar el TC y conserva la captura", () => {
    const { result } = preparar(0.08);
    expect(result.current.montoDestino).toBe(0);
    act(() => result.current.setField("tcQuote", 15));
    expect(result.current.montoDestino).toBe(0.01);
    expect(result.current.error).toBeNull();
    act(() => result.current.setField("tcQuote", 20));
    expect(result.current.error).toMatch(/destino.*0\.00.*redondeo/i);
    expect(result.current.state.montoOrigen).toBe(0.08);
  });

  it("USD0.01 a MXN conserva el abono positivo calculado", () => {
    const { result } = preparar(0.01, "usd", "mxn");
    expect(result.current.montoDestino).toBe(0.18);
    expect(result.current.error).toBeNull();
  });

  it.each([
    ["15 de diciembre", 18_617.88, "18.96160250", "353,024.84"],
    ["24 de diciembre", 9_305.03, "18.94889108", "176,320.00"],
  ])("muestra el abono exacto del %s al capturar la tasa del banco", (_, cargo, tasa, abono) => {
    render(<ConversionUsd monto={cargo} />);
    const campo = screen.getByRole("textbox", { name: /tipo de cambio/i });
    fireEvent.change(campo, { target: { value: tasa } });
    expect(campo).toHaveValue(tasa);
    expect(screen.getByText(new RegExp(abono.replace(".", "\\.")))).toBeInTheDocument();
  });
});
