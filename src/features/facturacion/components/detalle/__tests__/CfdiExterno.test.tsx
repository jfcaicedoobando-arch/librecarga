import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { ContextoExterno } from "../contextoExterno";
import { FacturaDetalleHeader } from "../FacturaDetalleHeader";
import { PagoRepCell } from "../PagoRepCell";
import { CfdiExterno } from "../CfdiExterno";
import { deriveFacturaFlags } from "../../../domain/facturaFlags";
import { consultarExterno, cotejarXml, posibleSerieExterna, type ExpedienteExterno } from "../../../services/cfdiExterno";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), invalidateQueries: vi.fn(), assertCurrent: vi.fn() }));
vi.mock("@/lib/auth/authOperationScope", () => ({ captureAuthDataScope: () => mocks }));
vi.mock("@/services/conciliacion2027", () => ({ clienteConciliacion: () => mocks }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => mocks }));

vi.mock("@/features/facturacion/hooks", () => ({ useTimbrarRep: () => ({ isPending: false }) }));
vi.mock("@/features/facturacion/hooks/useConsultarRep", () => ({ useConsultarRep: () => ({ isPending: false }) }));
vi.mock("@/features/facturacion/components/FacturaDownloadButton", () => ({ FacturaDownloadButton: () => null }));

const hoy = "2027-01-20";
const concepto = { linea: 1, importe: 10.5, descripcion: "Transporte", objeto: "01", iva: null, tasa: null, factor: null };
const resumen = {
  uuid: "ingreso", tipo: "I" as const, fecha: "2026-08-01", total: 20.5, moneda: "USD", emisor: "AAA010101AAA",
  receptor: "BBB010101BBB", folio: "949", metodo: "PPD", serie: null, tc: 18,
  conceptos: [concepto, { ...concepto, importe: 10, linea: 2, descripcion: "Entrega" }],
};
const ingreso = { id: "a", resumen, fuente: "SAT", pago: null, pendientes: false, desde: resumen.fecha, corte: hoy, nota: null };
const nota = { ...ingreso, id: "b", resumen: { ...resumen, tipo: "E" as const, total: 0.5, uuid: "egreso" } };
const expediente: ExpedienteExterno = { editable: true, revision: "r1", hoy, documentos: [] };
const factura = { numero: "949", serie: null, uuid_fiscal: null, facturapi_id: null, deleted_at: null };
const archivo = Object.assign(new File(["<xml/>"], "qa.xml"), {
  arrayBuffer: async () => new TextEncoder().encode("<xml/>").buffer,
});
const props = { facturaId: "f", saldo: 0.5, editable: true, expediente };

function autorizar(texto: RegExp, accion: string) {
  const boton = screen.getByText(accion);
  expect(boton).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Motivo y referencia del soporte"), { target: { value: "Verificación SAT QA" } });
  expect(boton).toBeDisabled();
  fireEvent.click(screen.getByLabelText(texto));
  fireEvent.click(boton);
}

describe("CFDI de otro ERP", () => {
  beforeEach(() => vi.resetAllMocks());
  it("presenta el origen y sólo da por verificado el complemento del pago cotejado", () => {
    const ver = (externo: ExpedienteExterno) => (
      <MemoryRouter>
        <FacturaDetalleHeader numero="949" estado="Emitida" sinTimbrar expediente="QA" externo={externo} />
        <ContextoExterno.Provider value={externo}>
          <PagoRepCell pagoId="p1" estadoRep="NoAplica" serieRep={null} folioRep={null} onPreview={vi.fn()} />
          <PagoRepCell pagoId="p2" estadoRep="Pendiente" serieRep={null} folioRep={null} onPreview={vi.fn()} />
        </ContextoExterno.Provider>
      </MemoryRouter>
    );
    const pagina = render(ver(expediente));
    expect(screen.getByText(/ERP anterior · XML por verificar/)).toBeVisible();
    expect(screen.queryByText("Sin timbrar")).toBeNull();
    expect(screen.getAllByText("REP por verificar")).toHaveLength(2);
    const rep = { ...ingreso, id: "r", pago: "p1", resumen: { ...resumen, tipo: "P" as const } };
    pagina.rerender(ver({ ...expediente, documentos: [ingreso, rep] }));
    expect(screen.getByText(/CFDI externo verificado/)).toBeVisible();
    expect(screen.getByText("REP externo verificado")).toBeVisible();
    expect(screen.getByText("REP por verificar")).toBeVisible();
    expect(screen.queryByText(/REP no aplica|REP pendiente/)).toBeNull();
  });
  it("filtra series sin tomar el corte técnico como prueba de origen ni activar timbrado", () => {
    expect(posibleSerieExterna(factura)).toBe(true);
    for (const cambio of [{ serie: "A" }, { numero: "950" }, { uuid_fiscal: "nativo" }, { facturapi_id: "pac" },
      { numero: "F949" }, { deleted_at: hoy }]) {
      expect(posibleSerieExterna({ ...factura, ...cambio })).toBe(false);
    }
    const flags = deriveFacturaFlags({ ...factura, estado: "Emitida", fecha_emision: hoy, externo: expediente },
      true, { pagosRepPendientes: 1 });
    const pue = { documentos: [{ resumen: { tipo: "I", metodo: "PUE" } }] };
    expect(deriveFacturaFlags({ ...factura, estado: "Emitida", externo: pue }, true,
      { saldo: 0.5, pagosActivos: 1 }, true).puedeRegistrarPago).toBe(false);
    expect(flags).toMatchObject({ puedeTimbrarDesdeSistema: false, repPendiente: false, puedeCancelarCfdi: false });
  });
  it("no aplica el piloto a otra organización y no guarda el XML en la lectura", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null }).mockResolvedValueOnce({ data: { ...expediente, xml: "privado" } });
    expect(await consultarExterno("ajena")).toBeNull();
    expect(await consultarExterno("f")).toEqual(expediente);
    mocks.rpc.mockResolvedValueOnce({ error: { code: "PGRST202" } });
    expect(await consultarExterno("f")).toBeNull();
  });
  it("bloquea archivos vacíos, otros formatos y cambios de sesión antes de transmitir", async () => {
    for (const f of [new File([], "archivo.xml"), new File(["abc"], "factura.pdf")]) {
      await expect(cotejarXml("f", f, "SAT")).rejects.toThrow(/XML/);
    }
    mocks.assertCurrent.mockImplementationOnce(() => { throw new Error("Sesión cambiada"); });
    await expect(cotejarXml("f", archivo, "SAT")).rejects.toThrow("Sesión cambiada");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("exige cobertura y vigencia en pasos separados tras una vista que no escribe", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { resumen, revision: "vista", hoy, huella: "sha", actualizar: true } })
      .mockResolvedValueOnce({ data: { documento: "a" } });
    render(<CfdiExterno {...props} />);
    fireEvent.click(screen.getByText("Cotejar XML original"));
    fireEvent.change(screen.getByLabelText(/Origen del XML/), { target: { value: "SAT" } });
    fireEvent.change(screen.getByLabelText(/Vista previa privada del XML/), { target: { files: [archivo] } });
    expect(await screen.findByText(/Ingreso 949/)).toHaveTextContent("PPD");
    expect(screen.getAllByText(/ObjetoImp 01/)).toHaveLength(2);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith("ag09_fiscal", { p_factura: "f", p_accion: "vista", p_datos: { xml: "<xml/>", fuente: "SAT" } });
    expect(screen.queryByText("Confirmar vínculo")).toBeNull();
    fireEvent.click(screen.getByLabelText(/Quedan REP/));
    fireEvent.click(screen.getByLabelText(/Revisé todas/));
    autorizar(/Verifiqué identidad/, "Confirmar vínculo");
    await waitFor(() => expect(mocks.invalidateQueries).toHaveBeenCalled());
    expect(mocks.rpc.mock.lastCall?.[1]).toMatchObject({ p_accion: "vincular",
      p_datos: { vigente: true, completo: true, pendientes: true, corte: hoy, revision: "vista" } });
  });
  it("descarta la vista sin escribir y muestra un rechazo seguro del servidor", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { resumen, revision: "vista", hoy, huella: "sha", actualizar: false } })
      .mockResolvedValueOnce({ error: { message: "CXCE_IDENTIDAD", details: "privado" } });
    render(<CfdiExterno {...props} />);
    fireEvent.click(screen.getByText("Cotejar XML original"));
    const cargar = () => fireEvent.change(screen.getByLabelText(/Vista previa privada del XML/), { target: { files: [archivo] } });
    cargar();
    fireEvent.click(await screen.findByText(/Descartar vista/));
    cargar();
    expect(await screen.findByRole("alert")).toHaveTextContent("No coinciden");
    expect(screen.queryByText(/privado/)).toBeNull();
    expect(mocks.invalidateQueries).not.toHaveBeenCalled();
  });
  it("explica el importe truncado sin habilitar la confirmación ni mostrar datos privados", async () => {
    const xml = `<c:Comprobante xmlns:c="http://www.sat.gob.mx/cfd/4" TipoDeComprobante="I"
      Folio="937" Fecha="2026-06-19T10:00:00" Moneda="USD" SubTotal="5450" Total="5470.00">
        <c:Impuestos TotalImpuestosTrasladados="20.00">
          <c:Traslados><c:Traslado Impuesto="002"/></c:Traslados>
        </c:Impuestos>
      </c:Comprobante>`;
    const original = Object.assign(new File([xml], "prueba.xml"), {
      arrayBuffer: async () => new TextEncoder().encode(xml).buffer,
    });
    mocks.rpc.mockResolvedValue({ error: { message: "CXCE_ORIGINAL", details: "privado" } });
    const migrada = { numero: "937", fecha_emision: "2026-06-19", moneda: "USD" as const, total: 5450 };
    render(<CfdiExterno {...props} migrada={migrada} />);
    fireEvent.click(screen.getByText("Cotejar XML original"));
    fireEvent.change(screen.getByLabelText(/Vista previa privada del XML/), { target: { files: [original] } });
    const alerta = await screen.findByRole("alert");
    expect(alerta).toHaveTextContent(/5,450.00.*5,470.00.*20.00.*coincide con el IVA/);
    expect(screen.queryByText(/privado|Confirmar vínculo/)).toBeNull();
    expect(mocks.invalidateQueries).not.toHaveBeenCalled();
    await expect(cotejarXml("f", original, "SAT", { ...migrada, numero: "940" })).rejects.toThrow(/no coincide de forma única/);
  });
  it("aplica únicamente el egreso autorizado, tras elegir concepto y revisar el efecto en el saldo", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { nota: "NC" } });
    const propuesta = { moneda: "USD", diferencia: 0.5, motivo: "Diferencia", fecha: hoy };
    render(<CfdiExterno {...props} expediente={{ ...expediente, documentos: [ingreso, nota], propuesta }} />);
    expect(screen.getByText(/Bonificación propuesta/)).toHaveTextContent("USD 0.50");
    fireEvent.click(screen.getByText("Aplicar NC ya emitida"));
    expect(screen.getByText(/Saldo actual/)).toHaveTextContent("Después de aplicar USD 0.00");
    expect(screen.queryByText("Aplicar NC al saldo")).toBeNull();
    fireEvent.change(screen.getByLabelText(/Concepto original/), { target: { value: "2" } });
    autorizar(/Autorizo aplicar/, "Aplicar NC al saldo");
    await waitFor(() => expect(mocks.invalidateQueries).toHaveBeenCalled());
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc.mock.lastCall?.[1]).toMatchObject({ p_accion: "aplicar",
      p_datos: { id: "b", linea: 2, revision: "r1", autorizar: true } });
  });
  it("no ofrece aplicación por saldo insuficiente, si ya se aplicó o en modo lectura", () => {
    const externo = { ...expediente, documentos: [ingreso, nota] };
    const { rerender } = render(<CfdiExterno {...props} expediente={externo} saldo={0.49} />);
    expect(screen.getByText(/NC sin aplicar/)).toBeTruthy();
    rerender(<CfdiExterno {...props} expediente={{ ...externo, documentos: [ingreso, { ...nota, nota: "aplicada" }] }} />);
    expect(screen.getByText("NC aplicada")).toBeTruthy();
    rerender(<CfdiExterno {...props} expediente={{ ...externo, editable: false }} />);
    expect(screen.queryByText(/Cotejar XML original/)).toBeNull();
    expect(screen.queryByText("Aplicar NC ya emitida")).toBeNull();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
