import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { BloqueAplicaciones } from "../DetallePagoAplicaciones";
import { MovimientoAusente } from "../DetallePagoSheet.movimiento";
import { BloquePago } from "../DetallePagoSheet.parts";
import { libroPagosColumns } from "../../routes/_sections/libroPagosColumns";
import { LibroPagosKpis } from "../../routes/_sections/LibroPagosKpis";
import type { PagoDetalleEncabezado } from "../../domain/pagoDetalle";
import type { PagoLibro } from "../../domain/libroPagos";

function celdaConciliacion(metodo_pago: string) {
  const col = libroPagosColumns().find((c) => c.id === "conciliado");
  if (typeof col?.cell !== "function") throw new Error("falta celda conciliación");
  const row: Pick<PagoLibro, "es_ajuste" | "conciliado" | "metodo_pago" | "cuenta_bancaria_id" | "movimiento_id"> = {
    es_ajuste: false, conciliado: false, metodo_pago, cuenta_bancaria_id: null, movimiento_id: null,
  };
  // SAFE-CAST: la celda sólo necesita las propiedades de conciliación.
  return col.cell({ row: { original: row } } as never) as React.ReactElement;
}
const devolucion: PagoDetalleEncabezado = {
  id: "a", tipo: "devolucion_anticipo", fecha: "2026-10-03", contraparte: "Proveedor",
  contraparte_id: "p", moneda: "MXN", monto: 0.03, tipo_cambio: 1, monto_mxn: 0.03,
  metodo_pago: "Transferencia", referencia: "Retorno reserva", cuenta_bancaria_id: "b", cuenta_alias: "Banco",
  cuenta_banco: "Banco", notas: null, embarque_id: null, diferencia_cambiaria_mxn: 0, estado_rep: null,
  folio_rep: null, es_ajuste: false, lote_id: null, estado: null, saldo_disponible: null,
  created_by: null, created_at: null,
};

describe("Tesorería AUD98/99/100 visible", () => {
  it.each(["USD", "MXN"])("sólo suma aplicaciones en la misma moneda que USD (%s)", moneda => {
    const base = { documento_tipo: "proveedor" as const, folio_proveedor: null, embarque_id: null,
      monto_aplicado: 10, total: 10, pagado: 10, notas_credito_aplicadas: 0, fecha_aplicacion: null, pago_id: "p" };
    render(<MemoryRouter><BloqueAplicaciones aplicaciones={[
      { ...base, documento_id: "1", folio: "FP-1", moneda: "USD" },
      { ...base, documento_id: "2", folio: "FP-2", moneda },
    ]} /></MemoryRouter>);
    if (moneda === "USD") expect(screen.getByText(/Total aplicado/)).toHaveTextContent("20.00");
    else expect(screen.queryByText(/Total aplicado/)).toBeNull();
  });
  it("FP11 expresa saldo actual cero y abre Pagos de la misma factura", () => {
    render(<MemoryRouter><BloqueAplicaciones aplicaciones={[{
      documento_id: "fp11", documento_tipo: "proveedor", folio: "FP-000011", folio_proveedor: null,
      embarque_id: null, moneda: "USD", monto_aplicado: 0.5, total: 1, pagado: 0.5,
      notas_credito_aplicadas: 0.5, fecha_aplicacion: null, pago_id: "p",
    }]} /></MemoryRouter>);
    expect(screen.getByText("Saldo actual")).toBeInTheDocument();
    expect(screen.getByText("USD 0.00")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "FP-000011" })).toHaveAttribute("href", "/compras/facturas/fp11?tab=pagos");
  });
  it.each(["Efectivo", "01"])("%s figura No aplica y la explicación coincide", (metodo) => {
    render(<MemoryRouter>{celdaConciliacion(metodo)}<MovimientoAusente metodoPago={metodo} /></MemoryRouter>);
    expect(screen.getByText("No aplica")).toBeInTheDocument();
    expect(screen.getByText(/no requiere conciliación/)).toBeInTheDocument();
    expect(screen.queryByText("Pendiente")).not.toBeInTheDocument();
  });
  it("devolución se etiqueta como entrada del proveedor y los KPIs conservan el bruto", () => {
    render(<MemoryRouter><BloquePago pago={devolucion} /></MemoryRouter>);
    expect(screen.getByText("Devolución de anticipo")).toBeInTheDocument();
    render(<LibroPagosKpis isLoading={false} isError={false} totales={{
      cobradoMxn: 0, pagadoMxn: 0.03, devueltoMxn: 0.03, netoMxn: 0, conteo: 2, sinTcCount: 0,
    }} />);
    expect(screen.getByText("Dinero recibido")).toBeInTheDocument();
    expect(screen.queryByText("Cliente")).not.toBeInTheDocument();
    expect(screen.getByText("Pagado a proveedores")).toBeInTheDocument();
    expect(screen.getByText(/Devoluciones de anticipos: MXN 0.03/)).toBeInTheDocument();
    expect(screen.getByText("Neto del periodo")).toBeInTheDocument();
  });

  it("distingue totales no disponibles de un período de cero pagos", () => {
    const totales = { cobradoMxn: 0, pagadoMxn: 0, devueltoMxn: 0, netoMxn: 0, conteo: 0, sinTcCount: 0 };
    const { rerender } = render(<LibroPagosKpis isLoading={false} isError totales={totales} />);

    expect(screen.getAllByText("N/D")).toHaveLength(4);
    expect(screen.getByText("No se pudieron cargar los totales del período.")).toBeInTheDocument();
    expect(screen.queryByText("MXN 0.00", { exact: true })).not.toBeInTheDocument();

    rerender(<LibroPagosKpis isLoading={false} isError={false} totales={totales} />);
    expect(screen.queryByText("N/D")).not.toBeInTheDocument();
    expect(screen.getAllByText("MXN 0.00", { exact: true })).toHaveLength(3);
    expect(screen.getByText("0", { exact: true })).toBeInTheDocument();
  });
});
