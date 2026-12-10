import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { formatCurrency, formatDate } from "@/lib/formatters";
import type { FacturaEstadoCuenta } from "@/features/facturacion/estadoCuenta/services/estadoCuenta";
import { DialogEnviarEstadoCuenta } from "../DialogEnviarEstadoCuenta";

const { enviar, transporte } = vi.hoisted(() => ({ enviar: vi.fn(), transporte: { pendiente: false } }));
vi.mock("@/features/cobranza/hooks/useEstadoCuentaEmail", () => ({
  useEstadoCuentaEmail: () => ({ mutate: enviar, isPending: transporte.pendiente }),
}));

vi.mock("@/features/facturacion/hooks/useContactosClienteParaEnvio", () => ({
  useContactosClienteParaEnvio: () => ({ data: { emailCliente: "principal@example.test", emailSugerido: "otro@example.test" } }),
}));

const factura = (
  moneda: FacturaEstadoCuenta["moneda"],
  total: number,
  saldo: number,
  dias_vencido: number,
): FacturaEstadoCuenta => ({
  id: `${moneda}-${total}`, numero: "F-1", cliente_id: "cliente", cliente_nombre: "Empresa",
  expediente: "", moneda, total, pagado: total - saldo, notas_credito_aplicadas: 0, saldo,
  fecha_emision: "2026-11-01", fecha_vencimiento: "2026-11-10", dias_vencido,
  estatus_cobranza: dias_vencido > 0 ? "Vencida" : "Vigente", estado_factura: "Emitida",
  pagos: [], notas_credito: [],
});

describe("resumen para enviar el estado de cuenta", () => {
  it("conserva la intención al reintentar y limpia el borrador sólo tras confirmar el descarte", () => {
    enviar.mockClear();
    function Formulario() {
      const [open, setOpen] = useState(true);
      return <><button onClick={() => setOpen(true)}>Reabrir</button><DialogEnviarEstadoCuenta
        open={open} onOpenChange={setOpen} clienteId="cliente" clienteNombre="Empresa"
        periodo="Histórico" desde={null} hasta={null} rows={[]} /></>;
    }
    render(<Formulario />);
    const mensaje = screen.getByLabelText("Mensaje opcional");
    fireEvent.change(mensaje, { target: { value: "Texto anterior" } });
    const boton = screen.getByRole("button", { name: "Enviar estado de cuenta" });
    fireEvent.click(boton);
    fireEvent.click(boton);
    expect(enviar.mock.calls[1][0].requestId).toBe(enviar.mock.calls[0][0].requestId);
    fireEvent.change(mensaje, { target: { value: "Texto corregido" } });
    fireEvent.click(boton);
    expect(enviar.mock.calls[2][0].requestId).not.toBe(enviar.mock.calls[1][0].requestId);
    fireEvent.change(screen.getByLabelText(/Correo del destinatario/), { target: { value: "otro@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    fireEvent.click(screen.getByRole("button", { name: "Seguir capturando" }));
    expect(mensaje).toHaveValue("Texto corregido");
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    fireEvent.click(screen.getByRole("button", { name: "Descartar" }));
    fireEvent.click(screen.getByRole("button", { name: "Reabrir" }));
    expect(screen.getByLabelText("Mensaje opcional")).toHaveValue("");
    expect(screen.getByLabelText(/Correo del destinatario/)).toHaveValue("");
    enviar.mockClear();
  });

  it("presenta importes por moneda y conserva el alcance de envío por cliente y período", () => {
    render(<DialogEnviarEstadoCuenta
      open onOpenChange={vi.fn()} clienteId="cliente" clienteNombre="Empresa"
      periodo="noviembre" desde="2026-11-01" hasta="2026-11-30"
      rows={[factura("MXN", 200, 123, 2), factura("MXN", 300, 110, 0), factura("USD", 50, 30, 0), factura("EUR", 19, 15, 3)]}
    />);

    expect(screen.getByText("Resumen de filas visibles")).toBeVisible();
    expect(screen.getByText(`${formatDate("2026-11-01")} al ${formatDate("2026-11-30")}`)).toBeVisible();
    expect(screen.getByText("El correo toma el periodo completo. Los importes de abajo resumen las filas visibles.")).toBeVisible();
    for (const [moneda, importes] of [["MXN", [500, 233, 123]], ["USD", [50, 30, 0]], ["EUR", [19, 15, 15]]] as const) {
      const importesMostrados = within(screen.getByLabelText(`Importes en ${moneda}`)).getAllByRole("definition");
      expect(importesMostrados.map((elemento) => elemento.textContent)).toEqual(importes.map((valor) => formatCurrency(valor, moneda)));
    }
    expect(screen.getByText("Se enviará a principal@example.test.")).toBeVisible();
    expect(enviar).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Enviar estado de cuenta" }));
    expect(enviar).toHaveBeenCalledExactlyOnceWith({
      clienteId: "cliente", periodo: "noviembre", fechaDesde: "2026-11-01", fechaHasta: "2026-11-30",
      contactoEmail: "principal@example.test", mensaje: undefined, requestId: expect.any(String),
    });
  });
});

it("RF-006 congela mensaje y destino hasta conocer el resultado del envío", () => {
  const dialogo = () => <DialogEnviarEstadoCuenta open onOpenChange={vi.fn()} clienteId="c1"
    clienteNombre="Cliente" periodo="Histórico" desde={null} hasta={null} rows={[]} />;
  const vista = render(dialogo());
  const destino = () => screen.getByLabelText(/Correo del destinatario/);
  const mensaje = () => screen.getByLabelText("Mensaje opcional");
  fireEvent.change(mensaje(), { target: { value: "Conciliación" } });
  fireEvent.click(screen.getByRole("button", { name: "Enviar estado de cuenta" }));
  transporte.pendiente = true;
  vista.rerender(dialogo());
  expect(destino()).toBeDisabled();
  expect(destino()).toHaveValue("principal@example.test");
  expect(mensaje()).toBeDisabled();
  transporte.pendiente = false;
  vista.rerender(<DialogEnviarEstadoCuenta open onOpenChange={vi.fn()} clienteId="c1"
    clienteNombre="Cliente" periodo="Histórico" desde={null} hasta={null} rows={[]} />);
  expect(mensaje()).toHaveValue("Conciliación");
  expect(destino()).toBeEnabled();
});
