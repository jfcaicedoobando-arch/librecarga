import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { ProformaConFactura } from "@/features/proformas/services";
import { fiscalCotizacionFixture } from "@/test/fixtures/snapshotFiscalCotizacion";
import { renderEstado, totalUnico } from "../historialProformasCeldas";

function proforma(estadoCliente: "pendiente" | "aceptada" | "rechazada"): ProformaConFactura {
  return {
    id: "proforma-1",
    estado_proforma: "pendiente",
    estado_cliente: estadoCliente,
    estado_revision: "aprobada",
    estado_aprobacion: "aprobada",
    total_mxn: 100,
    total_usd: 0,
  } as unknown as ProformaConFactura;
}

describe("historial de proformas del embarque (V-11)", () => {
  it("muestra los importes originales de cada moneda sin sumar dos veces los dólares", () => {
    const fiscal = fiscalCotizacionFixture({
      cliente_id: "cliente-prueba",
      bloques: [
        { moneda: "MXN", subtotal: 1500, iva: 240, ret_isr: 0, ret_iva: 0, total: 1740 },
        { moneda: "USD", subtotal: 15, iva: 2.4, ret_isr: 0, ret_iva: 0, total: 17.4 },
      ],
    });
    render(totalUnico({
      ...proforma("aceptada"), organization_id: fiscal.organization_id, cliente_id: "cliente-prueba",
      evaluacion_fiscal: fiscal, total_mxn: 2088, total_usd: 17.4,
    }));
    expect(screen.getByText(/1,740\.00/)).toBeVisible();
    expect(screen.getByText(/17\.40/)).toBeVisible();
    expect(screen.queryByText(/2,088/)).not.toBeInTheDocument();
  });

  it("mantiene ambos importes del encabezado histórico sin evaluación fiscal", () => {
    render(totalUnico({ ...proforma("aceptada"), total_usd: 25 }));
    expect(screen.getByText(/100\.00/)).toBeVisible();
    expect(screen.getByText(/25\.00/)).toBeVisible();
  });

  it("muestra espera de aprobación interna para clientes sin autorización externa", () => {
    const row = proforma("pendiente");
    render(renderEstado(row, [row], [], false));
    expect(screen.getByText("Pendiente aprobación interna")).toHaveClass("bg-warning/15");
  });

  it("marca como interna la aprobación de clientes de casa", () => {
    const row = proforma("aceptada");
    render(renderEstado(row, [row], [], false));
    expect(screen.getByText("Aprobada internamente")).toHaveClass("bg-success/15");
  });

  it("conserva el color de rechazo sin autorización externa", () => {
    const row = proforma("rechazada");
    render(renderEstado(row, [row], [], false));
    expect(screen.getByText("Rechazada")).toHaveClass("bg-destructive");
  });

  it.each([true, false])("prioriza Cancelada aunque exista factura (autorización: %s)", (requiereAutorizacion) => {
    const row = { ...proforma("aceptada"), estado_proforma: "cancelada", factura_id: "factura-1" };
    render(renderEstado(row, [row], [], requiereAutorizacion));
    expect(screen.getByText("Cancelada")).toHaveClass("bg-destructive");
    expect(screen.queryByText("Convertida")).not.toBeInTheDocument();
  });

  it("conserva el estado de envío externo para clientes que sí autorizan", () => {
    const row = proforma("pendiente");
    render(renderEstado(row, [row], [], true));
    expect(screen.getByText("Enviada al cliente")).toBeInTheDocument();
  });
});
