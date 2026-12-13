import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PasoReasignarPago } from "../PasoReasignarPago";
import { formatCurrency } from "@/lib/formatters";

it.each([["USD", "MXN", 100, 2000], ["MXN", "USD", 2000, 100]] as const)(
  "FIN-05 separa depósito %s y aplicación %s", (moneda, documental, monto, aplicado) => {
    const pago = { id: "p1", fecha_pago: "2026-12-04", monto, moneda, monto_aplicado_factura: aplicado,
      uuid_rep: null, estado_rep: null, rep_cancelado_en: null, rep_cancellation_status: null };
    render(<PasoReasignarPago pagos={[pago]} monedaOriginal={documental} facturaNueva={null} pagoSeleccionadoId="p1"
      onSeleccionarPago={vi.fn()} ordenanteNombre="Cliente" ordenanteRfc="" onOrdenanteNombre={vi.fn()}
      onOrdenanteRfc={vi.fn()} yaReasignado={false} bloqueoOrdenante={null} ordenanteAuto={null} />);
    expect(screen.getByText(formatCurrency(monto, moneda))).toBeInTheDocument();
    expect(screen.getByText(/Aplicado a la factura/)).toHaveTextContent(formatCurrency(aplicado, documental));
  },
);
