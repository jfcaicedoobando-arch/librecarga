import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { DetallePagoSheet } from "../DetallePagoSheet";
import { DistribuirEvidencia } from "../DistribuirEvidencia";
import { fetchEstadoCuentaBancario } from "../../services/estadoCuenta";
import { refPagoDeMovimiento } from "../../domain/pagoDetalle";
import { aplicarLote, datosLote, revisarLote } from "../../services/revisionLote";
import { RevisionLote } from "../RevisionLote";

const h = vi.hoisted(() => ({ rpc: vi.fn(), role: "contador" }));
vi.mock("../../hooks/usePagoDetalle", () => ({ usePagoDetalle: () => ({ data: {
  tipo: "lote_cobro", pago: { id, tipo: "lote_cobro", fecha: vista.fecha, moneda: "USD", monto: 350, cuenta_bancaria_id: id },
  movimiento: { id, concepto: "Lote", abono: 350, cargo: 0, cuenta_bancaria_id: id, fecha: vista.fecha, estado_conciliacion: "Conciliado" },
  aplicaciones: [],
} }) }));
vi.mock("../../hooks/useVinculosPdfPorMovimiento", () => ({ useVinculosPdfPorMovimiento: () => ({ data: new Map() }) }));
vi.mock("@/lib/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "persona" } }) }));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ role: h.role }) }));
vi.mock("@/hooks/shared/usePilotoBancario", () => ({ usePilotoBancario: () => true }));
vi.mock("@/hooks/shared/useOrgFilter", () => ({ useOrgFilter: () => ({ organizationId: "org" }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: h.rpc } }));

const id = "00000000-0000-4000-8000-000000000001";
const vista = {
  lote: id, cuenta: id, movimiento: id, banco: "Banco prueba", fecha: "2026-08-31", moneda: "USD",
  original: 350, auxiliar: 350, vigente: 250, diferencia: 100, bajas: 1, revision: "a".repeat(64), bloqueo: null,
  aplicaciones: [{ pago: id, baja: true, folio: "QA-2", factura: id, uuid: null, monto: 100,
    reemplazo: id, individual: id, rep: "Timbrado", folioRep: 2 }],
};

function abrir() {
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><RevisionLote lote={id} /></QueryClientProvider></MemoryRouter>);
}
beforeEach(() => { h.rpc.mockReset(); h.role = "contador"; });

it("un perfil operativo no inicia siquiera la consulta", () => {
  h.role = "operador";
  abrir();
  expect(h.rpc).not.toHaveBeenCalled();
});

it("descarta un lote que ya no coincide con el movimiento del enlace", async () => {
  h.rpc.mockResolvedValue({ data: vista });
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <RevisionLote lote={id} enlace={{ cuenta: id, fecha: vista.fecha, lote: id, movimiento: "otra-fila" }} />
  </QueryClientProvider></MemoryRouter>);
  expect(await screen.findByRole("alert")).toHaveTextContent("El lote dejó de coincidir");
  expect(screen.queryByText("Importe original del lote")).toBeNull();
  expect(h.rpc).toHaveBeenCalledOnce();
});

it("un reemplazo ambiguo bloquea la acción y mantiene la evidencia", async () => {
  h.rpc.mockResolvedValue({ data: { ...vista, bloqueo: "reemplazo" } });
  abrir();
  await screen.findByText(/Falta una coincidencia/);
  expect(screen.queryByRole("button", { name: /Revisar corrección/ })).toBeNull();
  expect(screen.getByText(/Bajas y reemplazos/)).toBeVisible();
  fireEvent.click(screen.getByText(/Bajas y reemplazos/));
  expect(screen.queryByRole("link", { name: /Ver reemplazo/ })).toBeNull();
  expect(screen.getByRole("link", { name: /Revisar factura/ })).toHaveAttribute("href", "/facturacion/" + id + "?tab=cobros");
});

it("solo manda la revisión del servidor con confirmación y motivo, y comprueba su acuse", async () => {
  const motivo = "Cobros comprobados";
  h.rpc.mockResolvedValueOnce({ data: vista }).mockResolvedValueOnce({ data: {
    lote: id, movimiento: id, revision: vista.revision, anterior: 350, actual: 250,
  } }).mockResolvedValue({ data: { ...vista, auxiliar: 250, diferencia: 0, bloqueo: "equilibrado" } });
  abrir();
  fireEvent.click(await screen.findByRole("button", { name: /Revisar corrección/ }));
  expect(h.rpc).toHaveBeenCalledTimes(1);
  const boton = screen.getByRole("button", { name: /Ajustar a/ });
  expect(boton).toBeDisabled();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: motivo } });
  expect(boton).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(boton);
  await waitFor(() => expect(h.rpc).toHaveBeenCalledWith("banco_revisar_lote",
    { p_lote: id, p_version: vista.revision, p_motivo: motivo }));
  expect(await screen.findByText(/Corrección registrada/)).toBeVisible();
  expect(await screen.findByText(/coincide con las aplicaciones/)).toBeVisible();
});

it("reconoce los lotes del auxiliar y avisa cuando sus cobros quedan fuera de la conciliación", async () => {
  const fecha = vista.fecha;
  h.rpc.mockResolvedValue({ data: { movimientos: [{ id, fecha, pago_factura_lote_id: id }] } });
  const aux = await fetchEstadoCuentaBancario(id, fecha, fecha);
  expect(refPagoDeMovimiento(aux.movimientos[0])).toEqual({ tipo: "lote_cobro", id });
  const linea = { id, fecha, concepto: "Entrada", referencia: "", importe: 100, archivo: "prueba",
    ocurrencia: 1, saldo: null, revision: null, vinculos: [] };
  const datos = { moneda: "USD", cierre: null, movimientos: [], filas: [linea], fechasLotePendiente: [fecha] };
  render(<DistribuirEvidencia linea={linea} datos={datos} enviar={vi.fn()} detalle="" aclaracion={false} irANota={vi.fn()} />);
  expect(screen.getByText(/Hay un lote de esta fecha/)).toBeVisible();
});

it("bloquea las respuestas ajenas, el envío sin revisión y el acuse de otro importe", async () => {
  h.rpc.mockResolvedValueOnce({ data: { ...vista, lote: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" } });
  await expect(revisarLote(id)).rejects.toThrow(/detalle/);
  const decision = { vista: datosLote.parse(vista), motivo: "Cotejo de prueba" };
  await expect(aplicarLote({ ...decision, motivo: "" })).rejects.toThrow(/Revisa/);
  h.rpc.mockResolvedValueOnce({ data: { lote: id, movimiento: id, revision: vista.revision, anterior: 350, actual: 300 } });
  await expect(aplicarLote(decision)).rejects.toThrow(/Actualiza/);
});

it("permite recuperar una consulta fallida y limpia la confirmación al cancelar", async () => {
  h.rpc.mockResolvedValueOnce({ error: { message: "MCP_ACCESO" } }).mockResolvedValue({ data: vista });
  abrir();
  fireEvent.click(await screen.findByText("Actualizar lote"));
  fireEvent.click(await screen.findByText("Revisar corrección del lote"));
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByText("Cancelar"));
  fireEvent.click(screen.getByText("Revisar corrección del lote"));
  expect(screen.getByRole("checkbox")).not.toBeChecked();
  expect(h.rpc).toHaveBeenCalledTimes(2);
});

it("abre la revisión en el propio detalle del lote y distingue la cabecera original", async () => {
  h.rpc.mockResolvedValue({ data: vista });
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <DetallePagoSheet ref_pago={{ tipo: "lote_cobro", id }} onOpenChange={vi.fn()} desdeAuxiliar />
  </QueryClientProvider></MemoryRouter>);
  expect(await screen.findByText("Revisar corrección del lote")).toBeVisible();
  expect(screen.getByText("Importe original del lote")).toBeVisible();
  expect(h.rpc).toHaveBeenCalledWith("banco_revisar_lote", { p_lote: id, p_motivo: null, p_version: null });
});

it("si se pierde el acuse, actualiza el auxiliar y no repite el ajuste", async () => {
  h.rpc.mockResolvedValueOnce({ data: vista }).mockRejectedValueOnce(new Error("Sin conexión"))
    .mockResolvedValue({ data: { ...vista, auxiliar: 250, diferencia: 0, bloqueo: "equilibrado" } });
  abrir();
  fireEvent.click(await screen.findByRole("button", { name: /Revisar corrección/ }));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Reemplazo comprobado" } });
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: /Ajustar a/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Comprueba el auxiliar");
  await waitFor(() => expect(h.rpc).toHaveBeenCalledTimes(3));
  fireEvent.click(screen.getByText("Actualizar lote"));
  expect(await screen.findByText(/coincide con las aplicaciones/)).toBeVisible();
  expect(h.rpc.mock.calls.filter(([, args]) => args.p_version)).toHaveLength(1);
});

it("AG05 compara las remesas elegidas con reemplazos únicos sin preparar ni aplicar ajustes", async () => {
  const app = vista.aplicaciones[0];
  const lote = { ...vista, auxiliar: 249755.79, vigente: 169499.74, diferencia: 80256.05, original: 249755.79,
    aplicaciones: [{ ...app, monto: 80256.05, folio: "F_TEST" },
      { ...app, monto: 169499.74, folio: "F_VIGENTE", baja: false, reemplazo: null, individual: null, folioRep: null, rep: "Pendiente" }] };
  const filas = [106128.14, 144943.41, -300].map((importe, i) => ({ id: "m" + i, importe, fecha: vista.fecha,
    concepto: "Depósito " + i, referencia: "", archivo: "banco", ocurrencia: 1, saldo: null, revision: null, vinculos: [] }));
  h.rpc.mockResolvedValueOnce({ data: lote }).mockResolvedValueOnce({ data: { moneda: "USD", cierre: null, filas, movimientos: [] } });
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <DetallePagoSheet ref_pago={{ tipo: "lote_cobro", id }} onOpenChange={vi.fn()}
      enlace={{ cuenta: id, fecha: vista.fecha, lote: id, movimiento: id }} />
  </QueryClientProvider></MemoryRouter>);
  expect(await screen.findByText("Exceso del auxiliar")).toBeVisible();
  expect(screen.getByText("USD 80,256.05", { selector: "dd" })).toBeVisible();
  expect(h.rpc).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("Revisar corrección del lote")).toBeNull();
  fireEvent.click(screen.getByText(/Bajas y reemplazos/));
  expect(screen.getByRole("link", { name: /Ver reemplazo/ })).toHaveAttribute("href", "/facturacion/" + id + "?tab=cobros#cobro-" + id);
  fireEvent.click(screen.getByText("Aplicaciones vigentes (1)"));
  expect(screen.getByRole("link", { name: /F_VIGENTE/ })).toHaveAttribute("href", "/facturacion/" + id + "?tab=cobros#cobro-" + id);
  fireEvent.click(screen.getByRole("button", { name: "Comparar depósitos del día" }));
  const cajas = await screen.findAllByRole("checkbox");
  expect(cajas).toHaveLength(2);
  for (const caja of cajas) fireEvent.click(caja);
  expect(screen.getByText(/Depósitos menos cobros/)).toHaveTextContent("USD 1,315.76");
  expect(h.rpc).toHaveBeenCalledTimes(2);
  expect(h.rpc.mock.calls[1]).toEqual(["banco_operar", { p_cuenta: id, p_accion: "revisar",
    p_datos: { inicio: "2026-08-01", fin: "2026-08-31" } }]);
});

it("oculta un detalle desactualizado antes de consultar sus aplicaciones", () => {
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <DetallePagoSheet ref_pago={{ tipo: "lote_cobro", id }} onOpenChange={vi.fn()}
      enlace={{ cuenta: id, fecha: vista.fecha, lote: id, movimiento: "otro" }} />
  </QueryClientProvider></MemoryRouter>);
  expect(screen.getByRole("alert")).toHaveTextContent("No se pudo verificar el lote");
  expect(screen.queryByText("Importe original del lote")).toBeNull();
  expect(h.rpc).not.toHaveBeenCalled();
});

it.each([2, 3])("coteja el lote equilibrado sólo contra el depósito y la versión solicitada (%s)", async version => {
  const linea = { id, fecha: vista.fecha, concepto: "Abono", referencia: "", importe: 349.5, archivo: "prueba",
    ocurrencia: 1, saldo: null, revision: null, vinculos: [], statementId: id, version };
  const movimiento = { id, fecha: vista.fecha, concepto: "Cargo", referencia: "", importe: -0.50, aplicado: 0,
    version: "v1", estadoConciliacion: "Ignorado" };
  h.rpc.mockResolvedValueOnce({ data: { ...vista, bajas: 0, diferencia: 0, vigente: 350, bloqueo: "equilibrado" } })
    .mockRejectedValueOnce(new Error("sin red"))
    .mockResolvedValue({ data: { moneda: "USD", cierre: null, filas: [linea], movimientos: [movimiento] } });
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <RevisionLote lote={id} soloConsulta enlace={{ cuenta: id, fecha: vista.fecha, lote: id, movimiento: id,
      deposito: { linea: id, version: 2, statementId: id } }} />
  </QueryClientProvider></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: "Reintentar cotejo" }));
  if (version === 2) {
    expect(await screen.findByText(/El lote excede al banco/)).toHaveTextContent("+USD 0.50");
    expect(screen.getByText(/Sin compensación automática/)).toHaveTextContent("Ignorado");
    expect(screen.getByRole("link", { name: /Revisar depósito/ })).toHaveAttribute("href",
      "/tesoreria/conciliacion?cuenta=" + id + "&mes=2026-08&linea=" + id);
  } else {
    expect(await screen.findByText(/versión del documento ya no coincide/)).toBeVisible();
    expect(screen.queryByText(/El lote excede/)).toBeNull();
  }
  expect(screen.queryByRole("button", { name: /Revisar corrección/ })).toBeNull();
});
