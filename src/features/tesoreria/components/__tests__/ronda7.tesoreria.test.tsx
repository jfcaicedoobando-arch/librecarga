import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { BotonVerPago } from "../BotonVerPago";
import { EstadoCuentaToolbar } from "../../routes/_sections/EstadoCuentaToolbar";
import { LibroPagosToolbar } from "../../routes/_sections/LibroPagosToolbar";
import { TesoreriaFlujoMonedas } from "../../routes/_sections/TesoreriaFlujoMonedas";
import { TesoreriaTopCartera } from "../../routes/_sections/TesoreriaTopCartera";
import { ListaCandidatos } from "../PanelConciliacionEstados";
import { HistorialBancario } from "../HistorialBancario";
import { ImportacionRevisionDialog } from "../ImportacionRevisionDialog";
import { FILTROS_LIBRO_PAGOS_INICIALES } from "../../domain/libroPagos";
import TesoreriaFlujo from "../../routes/TesoreriaFlujo";
import { calcularFlujoProyectado } from "../../domain/flujoProyectado";

vi.mock("../../hooks/useRevisionMes", () => ({ useApuntesHistorialBancario: () => ({ data: [] }) }));
vi.mock("@/features/tesoreria/hooks", () => ({
  useFlujoProyectado: () => ({
    data: {
      ...calcularFlujoProyectado({
        dias: 90, hoy: new Date(2026, 10, 23),
        cuentas: [{ id: "c1", alias: "USD", banco: "BBVA", moneda: "USD", saldo: 100 }],
        cobranza: [], cxp: [], liquidaciones: [], tipoCambioUsd: 18.25,
      }),
      tipo_cambio_fecha: "2026-11-23",
    },
  }),
}));
vi.mock("@/features/tesoreria/components/GraficoFlujoProyectado", () => ({ default: () => <span /> }));
vi.mock("@/features/tesoreria/components/TablaFlujoSemanal", () => ({ default: () => <span /> }));

describe("Ronda 7 · tesorería UI", () => {
  it("EstadoCuentaToolbar marca aria-invalid cuando Desde o Hasta son inválidas", () => {
    render(
      <EstadoCuentaToolbar
        cuentas={[{ id: "c1", alias: "Operativa", banco: "BBVA", moneda: "MXN" }]}
        cuentaId="c1"
        onCuentaChange={vi.fn()}
        rango={{ desde: "2026-10-01", hasta: "2026-10-31" }}
        onRangoChange={vi.fn()}
        texto=""
        onTextoChange={vi.fn()}
        tipo="todos"
        onTipoChange={vi.fn()}
      />,
    );
    const desde = screen.getByLabelText("Desde (fecha inicial del estado de cuenta)");
    const hasta = screen.getByLabelText("Hasta (fecha final del estado de cuenta)");
    fireEvent.change(desde, { target: { value: "05/11/2026" } });
    fireEvent.blur(desde);
    expect(desde).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(hasta, { target: { value: "01/09/2026" } });
    fireEvent.blur(hasta);
    expect(hasta).toHaveAttribute("aria-invalid", "true");
  });

  it("LibroPagosToolbar aplica límites min/max duros y aria-invalid en Desde y Hasta", () => {
    render(
      <LibroPagosToolbar
        cuentas={[{ id: "c1", alias: "Operativa", moneda: "MXN" }]}
        monedas={["MXN"]}
        metodos={["Transferencia"]}
        filtros={FILTROS_LIBRO_PAGOS_INICIALES}
        onFiltrosChange={vi.fn()}
        rango={{ desde: "2026-10-01", hasta: "2026-10-31" }}
        onRangoChange={vi.fn()}
      />,
    );
    const desde = screen.getByLabelText("Desde");
    const hasta = screen.getByLabelText("Hasta");
    fireEvent.change(desde, { target: { value: "10/11/2026" } });
    fireEvent.blur(desde);
    expect(desde).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(hasta, { target: { value: "10/09/2026" } });
    fireEvent.blur(hasta);
    expect(hasta).toHaveAttribute("aria-invalid", "true");
  });

  it("BotonVerPago hace focusable el indicador sin pago vinculado y usa text-label", () => {
    const { rerender } = render(
      <TooltipProvider>
        <BotonVerPago movimiento={{ estado_conciliacion: "Pendiente" }} onVerPago={vi.fn()} />
      </TooltipProvider>,
    );
    expect(screen.getByText("—")).toHaveClass("text-label");
    rerender(
      <TooltipProvider>
        <BotonVerPago movimiento={{ estado_conciliacion: "Conciliado" }} onVerPago={vi.fn()} />
      </TooltipProvider>,
    );
    expect(screen.getByText("Registro sin pago vinculado").closest("span[tabindex]")).toHaveAttribute("tabindex", "0");
  });

  it("TesoreriaFlujoMonedas y TesoreriaTopCartera usan encabezados h3 SectionHeading", () => {
    render(
      <MemoryRouter>
        <TooltipProvider>
          <TesoreriaFlujoMonedas flujo={{ por_cobrar_mxn: 100, por_cobrar_usd: 0, por_cobrar_eur: 0, por_pagar_mxn: 40, por_pagar_usd: 0, por_pagar_eur: 0, flujo_neto_mxn: 60, flujo_neto_usd: 0, flujo_neto_eur: 0, por_cobrar_total_mxn: 100, por_pagar_total_mxn: 40, flujo_incompleto: false }} />
          <TesoreriaTopCartera
            titulo="Por cobrar"
            items={[{ nombre: "Cliente A", moneda: "MXN", saldo: 1200, dias: 10 }]}
            vacio="Sin pendientes"
            tono="cobrar"
            totalVencido={1200}
            countVencido={1}
            verTodoLabel="Ver todo"
            verTodoTo="/cxc"
          />
        </TooltipProvider>
      </MemoryRouter>,
    );
    expect(screen.getAllByRole("heading", { level: 3, name: "MXN" })).toHaveLength(2);
  });

  it("ListaCandidatos formatea delta_monto con es-MX y aplica text-label", () => {
    render(
      <ListaCandidatos
        candidatos={[{
          tipo: "cxc", pago_id: "p1", contraparte: "Cliente X", fecha: "2026-10-05",
          referencia: "REF-1", moneda: "MXN", monto: 1500, delta_monto: 1234.5, delta_dias: 1,
        }]}
        hasData isLoading={false} isFetching={false} isError={false} onRetry={vi.fn()}
        isPending={false} onConciliar={vi.fn()} onIgnorar={vi.fn()}
      />,
    );
    expect(screen.getByText("CXC")).toHaveClass("text-label");
    expect(screen.getByText(/Δ monto 1,234\.50/)).toHaveClass("text-label", "tabular-nums");
  });

  it("LibroPagosToolbar admite rango vacío y HistorialBancario usa keys estables en cobros", () => {
    render(
      <LibroPagosToolbar
        cuentas={[]}
        monedas={[]}
        metodos={[]}
        filtros={FILTROS_LIBRO_PAGOS_INICIALES}
        onFiltrosChange={vi.fn()}
        rango={{ desde: "", hasta: "" }}
        onRangoChange={vi.fn()}
      />,
    );
    render(
      <HistorialBancario
        cuenta="c1"
        moneda="MXN"
        movimientos={[]}
        linea={{
          id: "l1", fecha: "2026-10-05", referencia: "R1", concepto: "Abono", importe: 100,
          saldo: null, archivo: "a.csv", ocurrencia: 1, versionLinea: "1", revision: null, vinculos: [],
          historial: [{
            id: "h1", movimiento: "m1", importe: 100, motivo: "ok", fecha: "2026-10-05", referencia: "R1", reverso: null, creado: "2026-10-05T12:00:00Z", autor: "u1",
            cobros: [
              { fechaPago: "2026-10-05", estadoRep: "Pendiente", timbrado: null },
              { fechaPago: "2026-10-06", estadoRep: "Timbrado", timbrado: "2026-10-06T12:00:00Z" },
            ],
          }],
        }}
      />,
    );
    expect(screen.getByText(/sin fecha de timbrado/)).toBeInTheDocument();
    expect(screen.getByText(/timbrado 06\/10\/2026/)).toBeInTheDocument();
  });

  it("ImportacionRevisionDialog y TesoreriaFlujo aplican overscroll-contain y formatTipoCambio", async () => {
    render(
      <ImportacionRevisionDialog
        confirmando={false}
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
        revision={{
          archivo: "estado.csv",
          original: new File(["x"], "estado.csv"),
          movimientos: [],
          sinImporte: 0,
          cuenta: { id: "c1", alias: "BBVA", banco: "BBVA", moneda: "MXN" },
          resumen: {
            desde: "2026-10-01", hasta: "2026-10-31", nuevas: 1, duplicadas: 0, vinculables: 0, ambiguas: 0,
            filas: [{
              estado: "Nueva",
              movimiento: {
                hash_dedupe: "h1", fecha: "2026-10-05", referencia: "R1", concepto: "Cargo", cargo: 10, abono: 0,
              },
            }],
          },
        } as never}
      />,
    );
    expect(screen.getByText(/R1 Cargo/).parentElement).toHaveClass("overscroll-contain");
    render(<MemoryRouter><TesoreriaFlujo /></MemoryRouter>);
    expect(await screen.findByText(/USD\/MXN 18\.2500 · Publicación DOF del 23\/11\/2026/)).toHaveClass("tabular-nums");
  });
});
