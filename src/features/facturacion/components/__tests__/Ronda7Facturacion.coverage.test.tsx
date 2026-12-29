import { fireEvent, render, screen } from "@testing-library/react";
import { FileDown } from "lucide-react";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AmbienteBadge } from "../AmbienteBadge";
import { CampoTipoCambio } from "../CampoTipoCambio";
import { FacturasEmitidasFooter } from "../FacturasEmitidasFooter";
import { NotasPago } from "../DialogRegistrarPagoParts";
import { ExportEmailButton } from "@/features/facturacion/estadoCuenta/components/ExportEmailButton";
import { ExportFileButton } from "@/features/facturacion/estadoCuenta/components/ExportFileButton";
import { buildFacturaColumns } from "@/features/facturacion/routes/facturacionColumns";
import { ComparativoConsistencia } from "../refacturacion/ComparativoConsistencia";
import { PasoCancelarOriginal } from "../refacturacion/PasoCancelarOriginal";
import { PasoCancelarRep } from "../refacturacion/PasoCancelarRep";
import { PasoReasignarPago } from "../refacturacion/PasoReasignarPago";
import { ReceptorFiscalSemaforo } from "../refacturacion/ReceptorFiscalSemaforo";
import { ConfirmarBody } from "../sustitucion/SustitucionBodies";
import { PasoFacturaNueva } from "../refacturacion/PasoFacturaNueva";
import { PasoDiagnostico } from "../refacturacion/PasoDiagnostico";
import { FacturaResumenCard } from "../detalle/FacturaResumenCard";
import { ConceptosMobileList } from "../detalle/FacturaConceptosRows";

vi.mock("@/features/catalogos/hooks/useExchangeRates", () => ({
  useExchangeRates: () => ({ data: null }),
}));
vi.mock("@/features/cobranza", () => ({
  DialogEnviarEstadoCuenta: () => null,
}));

const baseFactura = {
  id: "f1",
  numero: "F-001",
  estado: "Timbrada",
  uuid_fiscal: "UUID-1234",
  cliente_nombre: "Cliente SA",
  rfc_cliente: "CSA010101AAA",
  total: 1000,
  moneda: "MXN",
  cancellation_status: null,
  deleted_at: null,
};

describe("Ronda 7 · Facturación cobertura de componentes actualizados", () => {
  it("AmbienteBadge es enfocable y usa text-label en modo compacto", () => {
    render(<TooltipProvider><AmbienteBadge ambiente="sandbox" /></TooltipProvider>);
    const badge = screen.getByLabelText(/ambiente sandbox/i);
    expect(badge).toHaveAttribute("tabindex", "0");
    expect(badge).toHaveClass("text-label");
  });

  it("FacturasEmitidasFooter permite enfocar indicador Sin TC con teclado", () => {
    render(<FacturasEmitidasFooter facturas={[{ total: 100, moneda: "USD", estado: "Timbrada", tipo_cambio: null }]} />);
    expect(screen.getByText("Sin TC").closest("[tabindex]")).toHaveAttribute("tabindex", "0");
  });

  it("ExportEmailButton y ExportFileButton exponen tabIndex solo cuando están deshabilitados", () => {
    const { rerender } = render(
      <TooltipProvider>
        <ExportEmailButton clienteId="c1" clienteNombre="A" periodo="2026" desde={null} hasta={null} rows={[]} sinFilas busy={false} />
        <ExportFileButton label="CSV" icon={FileDown} tooltip="Exportar" busy={false} onClick={vi.fn()} disabled />
      </TooltipProvider>,
    );
    const wrappers = document.querySelectorAll("span[tabindex='0']");
    expect(wrappers).toHaveLength(2);
    rerender(
      <TooltipProvider>
        <ExportEmailButton clienteId="c1" clienteNombre="A" periodo="2026" desde={null} hasta={null} rows={[]} sinFilas={false} busy={false} />
        <ExportFileButton label="CSV" icon={FileDown} tooltip="Exportar" busy={false} onClick={vi.fn()} disabled={false} />
      </TooltipProvider>,
    );
    expect(document.querySelectorAll("span[tabindex='0']")).toHaveLength(0);
  });

  it("muestra la publicación real en un cobro USD y distingue la tasa manual del catálogo", () => {
    const values = { fecha: "2026-11-02", monto: "100", moneda: "USD", formaPago: "03", referencia: "", notas: "", cuentaBancariaId: "" };
    const props = { values, onChange: vi.fn(), monedaFactura: "USD", saldo: 100 };
    const rates = { usdMxn: 19.25, eurMxn: 21 };
    const { rerender } = render(<CampoTipoCambio {...props} rates={{ ...rates, fechaAplicada: "2026-10-30" }} />);
    expect(screen.getByText(/Publicación DOF del 30\/10\/2026/)).toBeVisible();
    rerender(<CampoTipoCambio {...props} rates={{ ...rates, fuente: "manual" }} />);
    expect(screen.getByText(/Captura manual del catálogo/)).toBeVisible();
    expect(screen.queryByText(/Publicación DOF/)).not.toBeInTheDocument();
  });

  it("CampoTipoCambio formatea cuadre y DOF con formatTipoCambio y maneja sugerido nulo", () => {
    const onChange = vi.fn();
    const values = { fecha: "2026-11-01", monto: "1950", moneda: "MXN", formaPago: "03", referencia: "", notas: "", cuentaBancariaId: "", tipoCambioManual: "20" };
    const { rerender } = render(
      <CampoTipoCambio values={values} onChange={onChange} monedaFactura="USD" saldo={100} rates={{ usdMxn: 19.25, eurMxn: 21 }} />,
    );
    const btnCuadre = screen.getByRole("button", { name: /Liquidar saldo exacto \(19\.5000\)/ });
    expect(btnCuadre).toBeInTheDocument();
    fireEvent.click(btnCuadre);
    expect(onChange).toHaveBeenCalledWith("tipoCambioManual", "19.5");
    expect(screen.getByText(/Referencia del día: 19\.2500\./)).toBeInTheDocument();
    rerender(<CampoTipoCambio values={values} onChange={onChange} monedaFactura="USD" saldo={100} rates={undefined} />);
    expect(screen.getByText(/Referencia del día: no disponible\./)).toBeInTheDocument();
  });

  it("NotasPago muestra TC con formatTipoCambio de 4 decimales", () => {
    render(
      <NotasPago esPpdTimbrada={false} monedaPago="USD" monedaFactura="MXN" montoNum={100} montoAplicado={1950} tipoCambio={19.5} excede={false} saldo={2000} />,
    );
    expect(screen.getByText(/TC: 19\.5000/)).toBeInTheDocument();
  });

  it("ComparativoConsistencia usa Alert para coincidencia y hallazgos", () => {
    const { rerender } = render(<ComparativoConsistencia data={{ ok: true, hallazgos: [], factura_original: undefined, factura_nueva: undefined }} />);
    expect(screen.getByRole("status")).toHaveTextContent(/coinciden con la factura original/i);
    rerender(<ComparativoConsistencia data={{ ok: false, hallazgos: [{ codigo: "TOT", mensaje: "Difiere total" }], factura_original: undefined, factura_nueva: undefined }} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Difiere total");
  });

  it("PasoCancelarOriginal y PasoCancelarRep renderizan alertas semánticas", () => {
    const { rerender } = render(<PasoCancelarOriginal original={{ ...baseFactura, estado: "Cancelada" }} rutaFiscal="01" cancelando={false} onCancelar={vi.fn()} onRefrescar={vi.fn()} />);
    expect(screen.getByRole("status")).toHaveTextContent(/fuera de circulación/i);
    rerender(<PasoCancelarOriginal original={{ ...baseFactura, cancellation_status: "pending" }} rutaFiscal="01" cancelando={false} onCancelar={vi.fn()} onRefrescar={vi.fn()} />);
    expect(screen.getByRole("status")).toHaveTextContent(/verificación/i);
    rerender(<PasoCancelarOriginal original={baseFactura} rutaFiscal="02" cancelando={false} onCancelar={vi.fn()} onRefrescar={vi.fn()} />);
    expect(screen.getByRole("alert")).toHaveTextContent(/72 h/i);
    rerender(<PasoCancelarRep pagos={[]} cargando={false} cancelandoId={null} onCancelarRep={vi.fn()} />);
    expect(screen.getByRole("status")).toHaveTextContent(/no tiene complemento/i);
    rerender(<PasoCancelarRep pagos={[{ id: "p1", fecha_pago: "2026-11-01", monto: 100, moneda: "MXN", monto_aplicado_factura: 100, uuid_rep: "U1", estado_rep: "Timbrado", rep_cancelado_en: null, rep_cancellation_status: "verifying" }]} cargando={false} cancelandoId={null} onCancelarRep={vi.fn()} />);
    expect(screen.getAllByRole("status").length).toBeGreaterThanOrEqual(1);
  });

  it("PasoReasignarPago, ReceptorFiscalSemaforo y ConfirmarBody usan Alert y font-mono", () => {
    const { rerender } = render(
      <PasoReasignarPago pagos={[]} monedaOriginal="MXN" pagoSeleccionadoId={null} onSeleccionarPago={vi.fn()} facturaNueva={baseFactura} ordenanteNombre="X" onOrdenanteNombre={vi.fn()} ordenanteRfc="XAXX010101000" onOrdenanteRfc={vi.fn()} yaReasignado={false} bloqueoOrdenante={null} ordenanteAuto={{ origen: "factura_nueva", nombre: "Cliente", rfc: "CSA010101AAA", numeroFactura: "F-001" }} />,
    );
    expect(screen.getByText("CSA010101AAA")).toHaveClass("font-mono");
    expect(screen.getByRole("status")).toHaveTextContent(/Destino:/i);
    rerender(
      <PasoReasignarPago pagos={[]} monedaOriginal="MXN" pagoSeleccionadoId={null} onSeleccionarPago={vi.fn()} facturaNueva={baseFactura} ordenanteNombre="X" onOrdenanteNombre={vi.fn()} ordenanteRfc="" onOrdenanteRfc={vi.fn()} yaReasignado bloqueoOrdenante={null} ordenanteAuto={null} />,
    );
    expect(screen.getByRole("status")).toHaveTextContent(/Ya se trasladaron los pagos/i);
    rerender(<ReceptorFiscalSemaforo clienteId="c1" receptor={{ nombre: "Cliente SA", rfc: "CSA010101AAA", regimen_fiscal: "601", codigo_postal: "64000" }} />);
    expect(screen.getByRole("status")).toHaveTextContent(/listo para facturar/i);
    rerender(<ReceptorFiscalSemaforo clienteId="c1" receptor={{ nombre: "", rfc: "", regimen_fiscal: "", codigo_postal: "" }} />);
    expect(screen.getByRole("alert")).toHaveTextContent(/Faltan datos fiscales/i);
    rerender(<ConfirmarBody numero="F-001" isLoading={false} timbrada={false} estadoLabel="Borrador" />);
    expect(screen.getAllByRole("status")).toHaveLength(2);
    rerender(<ConfirmarBody numero="F-001" isLoading={false} timbrada estadoLabel="Timbrada" />);
    expect(screen.getAllByRole("status")).toHaveLength(2);
  });

  it("PasoFacturaNueva y PasoDiagnostico aplican font-mono a folio, RFC y UUID", () => {
    const { rerender } = render(
      <PasoFacturaNueva facturaNueva={baseFactura} estadoFacturaNueva="vigente" clienteDestinoNombre="Cliente" duplicando={false} consultando={false} onDuplicar={vi.fn()} onIrABorrador={vi.fn()} onRefrescar={vi.fn()} consistencia={null} consistenciaCargando={false} />,
    );
    expect(screen.getByText("F-001")).toHaveClass("font-mono");
    expect(screen.getByText("CSA010101AAA")).toHaveClass("font-mono");
    expect(screen.getByText("UUID-1234")).toHaveClass("font-mono");
    rerender(
      <PasoDiagnostico numeroOriginal="F-001" clienteOriginal="Orig" rfcOriginal="ORI010101AAA" total={100} moneda="MXN" clientes={[{ id: "c1", nombre: "Dest", rfc: "DES010101AAA", regimen_fiscal: "601", codigo_postal: "64000", uso_cfdi_default: null, dias_credito: null, limite_credito_mxn: null }]} clienteDestinoId="c1" onClienteDestino={vi.fn()} rutaFiscal="01" onRutaFiscal={vi.fn()} motivo="" onMotivo={vi.fn()} bloqueado receptorDestino={null} />,
    );
    expect(screen.getByLabelText("Folio")).toHaveClass("font-mono");
    expect(screen.getByLabelText("RFC actual")).toHaveClass("font-mono");
    expect(screen.getByLabelText("RFC destino")).toHaveClass("font-mono");
    rerender(
      <PasoDiagnostico numeroOriginal="F-001" clienteOriginal="Orig" rfcOriginal="ORI010101AAA" total={100} moneda="MXN" clientes={[{ id: "c1", nombre: "Dest", rfc: "DES010101AAA", regimen_fiscal: "601", codigo_postal: "64000", uso_cfdi_default: null, dias_credito: null, limite_credito_mxn: null }]} clienteDestinoId="c1" onClienteDestino={vi.fn()} rutaFiscal="01" onRutaFiscal={vi.fn()} motivo="" onMotivo={vi.fn()} bloqueado={false} receptorDestino={null} />,
    );
    expect(screen.getByLabelText("RFC destino")).toHaveClass("font-mono");
  });

  it("FacturaResumenCard y FacturaConceptosRows usan formatTipoCambio y formatNumber es-MX", () => {
    render(
      <>
        <FacturaResumenCard factura={{ ...baseFactura, moneda: "USD", tipo_cambio: 19.5, fecha_emision: "2026-11-01", fecha_vencimiento: "2026-12-01", dias_credito: 30, notas: null, referencia_bl: null } as never} />
        <ConceptosMobileList conceptos={[{ descripcion: "Flete", cantidad: 1, importe: 1000, tasa_ret_isr: 0.0125, monto_ret_isr: 12.5, tasa_ret_iva: 0.1067, monto_ret_iva: 106.7 }]} moneda="USD" mostrarEmbarque={false} inferirTipoIva={() => "gravado_16"} />
      </>,
    );
    expect(screen.getByText("19.5000")).toBeInTheDocument();
    expect(screen.getByText(/Ret\. ISR 1\.25%/)).toBeInTheDocument();
    expect(screen.getByText(/Ret\. IVA 10\.67%/)).toBeInTheDocument();
  });

  it("facturacionColumns hace enfocable badge Enviada con tabIndex 0", () => {
    const cols = buildFacturaColumns();
    const colNumero = cols.find((c) => c.id === "numero");
    const cell = colNumero?.cell;
    if (typeof cell !== "function") throw new Error("cell faltante");
    render(
      <TooltipProvider>
        {cell({ row: { original: { ...baseFactura, ambiente: "live", enviada_cliente_at: "2026-11-01T12:00:00Z" } } } as never)}
      </TooltipProvider>,
    );
    expect(screen.getByText("Enviada").closest("[tabindex]")).toHaveAttribute("tabindex", "0");
  });
});
