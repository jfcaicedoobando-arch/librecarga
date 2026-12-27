import { render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { lecturaVacia, periodoPdf } from "../../domain/estadoPdf";
import type { EstadoPdf } from "../../services/estadoPdf";
import { saldoVerificado, useCierrePdf, type CierrePdf } from "../../hooks/useCierrePdf";
import { ResumenConciliacionCards } from "../ResumenConciliacionCards";

const cuenta = { id: "cuenta", organization_id: "org", banco: "BBVA", numero_cuenta: "76543210", moneda: "MXN" };
const mes = "2026-08";
const lectura = { ...lecturaVacia(), ...periodoPdf(mes), status: "verified", bank: "BBVA", currency: "MXN",
  accountLast4: "3210", opening: 20, closing: 20, credits: 0, debits: 0, creditCount: 0, debitCount: 0 } as const;
const pdf: EstadoPdf = { ...periodoPdf(mes), id: "prueba", currency: "MXN", version: 3, deliveredVersion: 3,
  status: "verified", support: "sha256:" + "0".repeat(64), lectura };

it("exige una lectura verificada única, del periodo, banco, moneda y terminación correctos", () => {
  expect(saldoVerificado([], cuenta, mes)).toBeUndefined();
  expect(saldoVerificado([pdf, pdf], cuenta, mes)).toBeUndefined();
  expect(saldoVerificado([pdf], cuenta, "2026-09")).toBeUndefined();
  expect(saldoVerificado([pdf], { ...cuenta, banco: "BASE" }, mes)).toBeUndefined();
  expect(saldoVerificado([pdf], { ...cuenta, numero_cuenta: "1000" }, mes)).toBeUndefined();
  expect(saldoVerificado([pdf], { ...cuenta, moneda: "USD" }, mes)).toBeUndefined();
  for (const status of ["withdrawn", "received", "review"] as const) {
    expect(saldoVerificado([{ ...pdf, status }], cuenta, mes)).toBeUndefined();
  }
  for (const cambio of [{ closing: null }, { status: "review" as const }, { from: "2026-08-02" }, { currency: "USD" as const }]) {
    expect(saldoVerificado([{ ...pdf, lectura: { ...lectura, ...cambio } }], cuenta, mes)).toBeUndefined();
  }
  expect(saldoVerificado([pdf, { ...pdf, status: "withdrawn" }], cuenta, mes)).toBe(20);
});

function Lectura({ estado, periodo, onCierre, actualizando }: {
  estado: EstadoPdf; periodo: string; onCierre: (valor?: CierrePdf) => void; actualizando: boolean;
}) {
  useCierrePdf({ onCierre, cuenta, mes: periodo }, [estado], actualizando, false);
  return null;
}

function Resumen({ periodo, estado, actualizando = false }: { periodo: string; estado?: EstadoPdf; actualizando?: boolean }) {
  const [cierre, cambiar] = useState<CierrePdf>();
  return <>
    {estado && <Lectura estado={estado} onCierre={cambiar} periodo={periodo} actualizando={actualizando} />}
    <ResumenConciliacionCards saldo={19} cierrePdf={cierre} moneda="MXN" isLoading={false} isError={false}
      retrying={false} onRetry={vi.fn()} resumen={{ total_movimientos: 5, pendientes: 2, conciliados: 3, ignorados: 0,
        cargos_pendientes: 4.64, abonos_pendientes: 0 }} />
  </>;
}

it("muestra ambos saldos disponibles sin inventar conteos mientras se carga el resumen", () => {
  const { container } = render(<ResumenConciliacionCards saldo={19} cierrePdf={{ fecha: "2026-08-31", saldo: 20 }}
    moneda="MXN" isLoading isError={false} retrying={false} onRetry={vi.fn()} />);
  expect(screen.getByText("MXN 19.00")).toBeVisible();
  expect(screen.getByText("MXN 20.00")).toBeVisible();
  expect(container.querySelector('[aria-busy="true"]')?.children).toHaveLength(6);
  expect(screen.queryByText("Sin pago asociado")).toBeNull();
});

it("separa saldo y cierre incluso en cero y retira el cierre al cambiar de mes, refrescar o desmontar la lista", () => {
  const { rerender } = render(<Resumen periodo={mes} estado={pdf} />);
  expect(screen.getByText(/Saldo actual del auxiliar/)).toBeVisible();
  expect(screen.getByText(/Cierre del PDF · agosto de 2026/)).toBeVisible();
  expect(screen.getByText("MXN 20.00")).toBeVisible();
  rerender(<Resumen periodo={mes} estado={pdf} actualizando />);
  expect(screen.queryByText(/Cierre del PDF/)).toBeNull();
  rerender(<Resumen periodo="2026-09" estado={pdf} />);
  expect(screen.queryByText(/Cierre del PDF/)).toBeNull();
  const septiembre = periodoPdf("2026-09");
  rerender(<Resumen periodo="2026-09" estado={{ ...pdf, ...septiembre,
    lectura: { ...lectura, ...septiembre, opening: 0, closing: 0 } }} />);
  expect(screen.getByText(/Cierre del PDF · septiembre de 2026/).parentElement).toHaveTextContent("MXN 0.00");
  rerender(<Resumen periodo="2026-09" />);
  expect(screen.queryByText(/Cierre del PDF/)).toBeNull();
  expect(screen.getByText("MXN 19.00")).toBeVisible();
});
