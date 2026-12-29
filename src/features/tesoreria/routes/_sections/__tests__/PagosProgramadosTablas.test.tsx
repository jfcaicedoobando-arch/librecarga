import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { agruparPorSemana } from "../../../domain/pagosProgramados";
import { buildPagosProgramadosColumns } from "../pagosProgramadosColumns";
import { PagosProgramadosTablas } from "../PagosProgramadosTablas";

vi.mock("@/hooks/shared", () => ({ useIsMobile: () => true }));

const sinFecha = { id: "1", proveedor_nombre: "Proveedor", folio_proveedor: "FP-1", fecha_vencimiento: null,
  fecha_programada_pago: null, moneda: "USD", total: 137, saldo: 137, estado_aprobacion: "aprobada" };
const semanal = { ...sinFecha, id: "2", folio_proveedor: "FP-2", fecha_programada_pago: "2026-08-13" };
const abrir = vi.fn(), pagar = vi.fn(), todas = vi.fn();

function vista(permiso: boolean, vacio = false) {
  return <MemoryRouter><TooltipProvider>
    <PagosProgramadosTablas columns={buildPagosProgramadosColumns(pagar, abrir, permiso)}
      semanas={vacio ? [] : agruparPorSemana([semanal])} sinFecha={vacio ? [] : [
        sinFecha, { ...sinFecha, id: "3", estado_aprobacion: "rechazada" },
      ]}
      onEjecutarPago={permiso ? pagar : undefined} onAbrirFactura={abrir} onVerTodas={todas} />
  </TooltipProvider></MemoryRouter>;
}

it("respeta la autorización de pago, el total semanal y los pagos sin fecha en móvil", () => {
  const { rerender } = render(vista(false));
  expect(screen.getByText("Totales").parentElement).toHaveTextContent("USD 137.00");
  expect(screen.getByText("Totales").closest("tr")).toBeNull();
  expect(screen.getByText("Sin fecha de pago (2)")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Revisar aprobación" }));
  expect(abrir).toHaveBeenCalledWith(expect.objectContaining({ id: "3" }));
  expect(screen.queryByRole("button", { name: "Registrar pago" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Programar pago" }));
  expect(abrir).toHaveBeenCalledWith(sinFecha);
  rerender(vista(true));
  fireEvent.click(screen.getByRole("button", { name: "Registrar pago" }));
  expect(pagar).toHaveBeenCalledWith(semanal);
  rerender(vista(false, true));
  fireEvent.click(screen.getByRole("button", { name: "Ver todas las pendientes" }));
  expect(todas).toHaveBeenCalledOnce();
});
