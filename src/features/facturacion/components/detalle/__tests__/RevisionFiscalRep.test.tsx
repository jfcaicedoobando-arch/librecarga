import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SustituirRep } from "../SustituirRep";
import { formatDate } from "@/lib/formatters";

const revisar = vi.hoisted(() => vi.fn());
vi.mock("@/features/tesoreria", () => ({ CobroEnTesoreria: (props: unknown) => {
  revisar(props);
  return <span>Revisar cobro</span>;
} }));

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));

const fiscal = { tipoCambioAnterior: 1, tipoCambio: 17, fuente: "DOF · 2026-08-13", fecha: "2026-08-14",
  ivaAnterior: 0, iva: 16, totalMxnAnterior: 116, totalMxn: 1972, ivaMxn: 272, conciliado: true,
  grupos: [{ factor: "Tasa", tasa: 0.16, base: 100, importe: 16 }], diferencias: ["tipoCambio", "iva", "totales"] };
const vista = { original: "ORIGINAL", anterior: 116, recibido: 116, aplicado: 116, saldo: 0, parcialidad: 1,
  moneda: "USD", divisa: "USD", fecha: fiscal.fecha, factura: "factura", equivalencia: 1, fase: "preparada", fiscal,
  revision: "r1", sustituto: null };
const pago = { id: "pago", organization_id: "org", factura_id: "factura", cuenta_bancaria_id: "cuenta",
  monto: 41820, monto_aplicado_factura: 41820, moneda: "USD", fecha_pago: "2026-08-13", forma_pago: "03" };
const montar = (propuestaMcp?: string, conCobro = false) => render(<QueryClientProvider client={new QueryClient()}>
  <SustituirRep id="pago" uuid="original" folio="P" cerrar={vi.fn()} propuestaMcp={propuestaMcp} pago={conCobro ? pago : undefined} />
</QueryClientProvider>);
function captura(tc: string) {
  fireEvent.change(screen.getByLabelText(/Pesos por dólar/), { target: { value: tc } });
  fireEvent.change(screen.getByLabelText("Referencia del soporte"), { target: { value: "Remesa 12345" } });
}

describe("Revisión fiscal de un único cobro", () => {
  beforeEach(() => { invoke.mockReset(); revisar.mockReset(); });
  it.each(["2026-08-24", null, "fuera de formato"])("P26 coteja la fecha del XML %s sin permitir timbrar", async xml => {
    const fechas = { registro: "2026-08-21", xml, cobro: "2026-08-26" };
    invoke.mockResolvedValueOnce({ error: { context: Response.json({ error: "sustitucion_rep", message: "Fechas inconsistentes",
      diagnostico: { codigo: "REP_FECHA_FACTURA", fechas, url: "/otra-cuenta" } }) } });
    montar(undefined, true);
    expect(await screen.findByRole("region", { name: "Comparar fechas" })).toBeVisible();
    expect(screen.getByText(formatDate(fechas.registro))).toBeVisible();
    expect(screen.getByText(formatDate(fechas.cobro))).toBeVisible();
    expect(screen.getByText(xml === "2026-08-24" ? formatDate(xml) : "Por verificar")).toBeVisible();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    expect(revisar).not.toHaveBeenCalled();
    expect(invoke).toHaveBeenCalledOnce();
  });

  it("P3 sólo ofrece el mismo cobro si el origen no está verificado", async () => {
    invoke.mockResolvedValueOnce({ error: { context: Response.json({ error: "sustitucion_rep",
      message: "No se pudo verificar el origen del cobro en esta cuenta.",
      diagnostico: { codigo: "REP_ORIGEN", cuenta: "otra-cuenta" } }) } });
    montar(undefined, true);
    expect(await screen.findByText("Revisar cobro")).toBeVisible();
    expect(revisar).toHaveBeenCalledWith(expect.objectContaining({ org: "org", cuenta: "cuenta", pago: "pago", referencias: undefined }));
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("P18 abre la revisión del abono sin modificar el pago ni el tipo de cambio operativo", async () => {
    invoke.mockResolvedValueOnce({ data: { ...vista, recibido: 41820, anterior: 41820, aplicado: 41820, fase: "bloqueada",
      fiscal: { ...fiscal, conciliado: false, tipoCambio: 17.0627, iva: 120 } } });
    montar(undefined, true);
    expect(await screen.findByText("Revisar cobro")).toBeVisible();
    expect(revisar).toHaveBeenCalledWith(expect.objectContaining({
      pago: "pago", referencias: [{ id: "pago", cuenta: "cuenta", fecha: "2026-08-13", monto: 41820, moneda: "USD" }],
    }));
    expect(screen.getByText("17.0627")).toBeVisible();
    expect(screen.getByText("120.00")).toBeVisible();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(invoke).toHaveBeenCalledOnce();
  });
  it("mantiene ambos montos y bloquea la emisión hasta vincular el abono", async () => {
    invoke.mockResolvedValue({ data: { ...vista, fase: "bloqueada", fiscal: { ...fiscal, conciliado: false } } });
    montar();
    expect(await screen.findByText(/vincula el abono/)).toBeVisible();
    expect(screen.getByText(/tipo de cambio, IVA, totales/)).toBeVisible();
    expect(screen.getByText("1,972.00")).toBeVisible();
    expect(screen.getByText(/Base USD 100.00/)).toBeVisible();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(invoke).toHaveBeenCalledTimes(1);
  });
  it("el enlace MCP fija la revisión y no admite sobrescribir la tasa", async () => {
    invoke.mockResolvedValue({ data: vista });
    montar("propuesta");
    expect(await screen.findByText(/Fuente del tipo de cambio/)).toBeVisible();
    expect(screen.queryByText("Revisar otra tasa documentada")).toBeNull();
    expect(screen.getByRole("button", { name: "Timbrar sustituto" })).toBeDisabled();
  });
  it("editar descarta el consentimiento y recalcular no timbra. El mismo respaldo llega sólo al primer paso", async () => {
    const cambio = { ...vista, revision: "r2", fiscal: { ...fiscal, tipoCambio: 18, fuente: "Soporte · Remesa 12345" } };
    invoke.mockResolvedValueOnce({ data: vista }).mockResolvedValueOnce({ data: cambio })
      .mockResolvedValueOnce({ data: { ...cambio, fase: "emitido", sustituto: "NUEVO" } })
      .mockResolvedValueOnce({ data: { ...cambio, fase: "cancelando", sustituto: "NUEVO" } });
    montar();
    fireEvent.click(await screen.findByRole("checkbox"));
    fireEvent.click(screen.getByText("Revisar otra tasa documentada"));
    expect(screen.queryByText("Timbrar sustituto")).toBeNull();
    captura("1");
    expect(screen.getByText("Recalcular propuesta")).toBeDisabled();
    fireEvent.click(screen.getByText("Volver"));
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    fireEvent.click(screen.getByText("Revisar otra tasa documentada"));
    captura("18");
    fireEvent.click(screen.getByText("Recalcular propuesta"));
    expect(await screen.findByText(/Soporte · Remesa/)).toBeVisible();
    const soporte = { tipoCambio: 18, referencia: "Remesa 12345" };
    expect(invoke.mock.calls[1][1].body).toMatchObject({ sustitucion: "vista", soporte });
    expect(screen.getByText("Timbrar sustituto")).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByText("Timbrar sustituto"));
    expect(await screen.findByText("Solicitar cancelación del original")).toBeDisabled();
    expect(invoke.mock.calls[2][1].body).toMatchObject({ sustitucion: "timbrar", revision: "r2", soporte });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByText("Solicitar cancelación del original"));
    await waitFor(() => expect(screen.getByText("Actualizar estado")).toBeVisible());
    expect(invoke.mock.calls[3][1].body).not.toHaveProperty("soporte");
  });
  it("sin respaldo DOF ofrece documentar y no autoriza si la nueva tasa es inválida", async () => {
    invoke.mockImplementation(async () => ({ error: { context: Response.json({ error: "REP_TASA", message: "Falta tasa" }) } }));
    montar();
    expect(await screen.findByText("Falta tasa")).toBeVisible();
    captura("17");
    fireEvent.click(screen.getByText("Recalcular propuesta"));
    await waitFor(() => expect(screen.getByText("Recalcular propuesta")).toBeEnabled());
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
  it("ante un error recupera una vista nueva y descarta la autorización", async () => {
    invoke.mockResolvedValueOnce({ error: { context: Response.json({ error: "sustitucion_rep", message: "Aviso de prueba" }) } })
      .mockResolvedValueOnce({ data: vista });
    montar();
    expect(await screen.findByRole("alert")).toBeVisible();
    fireEvent.click(screen.getByText("Actualizar estado"));
    expect(await screen.findByRole("checkbox")).not.toBeChecked();
  });
  it("si coincide, no habilita timbrado", async () => {
    invoke.mockResolvedValue({ data: { ...vista, fase: "coincide", fiscal: { ...fiscal, diferencias: [], grupos: [] } } });
    montar();
    expect(await screen.findByText("Sin diferencias fiscales")).toBeVisible();
    expect(screen.getByText("Sin objeto de impuesto")).toBeVisible();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});
