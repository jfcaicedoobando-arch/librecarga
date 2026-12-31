import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { Bandeja, Linea } from "../../domain/evidencia";
import { DistribuirEvidencia } from "../DistribuirEvidencia";

const { libro, vigente } = vi.hoisted(() => ({ libro: vi.fn(), vigente: vi.fn() }));
vi.mock("../../services/libroPagos", () => ({ fetchLibroPagos: libro }));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ role: "contador" }) }));
vi.mock("@/lib/auth/authOperationScope", () => ({
  captureAuthDataScope: () => ({
    userId: "usuario", organizationId: "organizacion", generation: 1, assertCurrent: vi.fn(), isCurrent: vigente,
  }),
}));

const fecha = "2026-09-10";
const linea: Linea = {
  id: "linea", fecha, importe: 100, referencia: "Ref", concepto: "Entrada", saldo: null,
  archivo: "qa", ocurrencia: 1, revision: null, vinculos: [], versionLinea: "l",
};
function preparar(importes = [40, 60], soporteConRep = false) {
  const movimientos = importes.map((importe, i) => ({
    fecha, id: "m" + i, concepto: "Cobro " + i, referencia: "Ref", aplicado: 0, importe, version: "v", versionSaldo: "s",
  }));
  const pagos = movimientos.map((m, i) => ({
    fecha, tipo: "cobro", id: "p" + i, movimiento_id: m.id, importe: m.importe, monto: m.importe,
    cuenta_bancaria_id: "cuenta", contraparte: "Cliente QA", contraparte_id: "c", documento_id: "f" + i,
    documento_folio: "F" + i, moneda: "USD", estado_rep: "Timbrado", folio_rep: soporteConRep ? "P" + i : null, lote_id: null,
  }));
  const datos: Bandeja = { moneda: "USD", cierre: null, movimientos, filas: [linea] };
  const client = new QueryClient();
  const enviar = vi.fn();
  const componente = (pendiente = false) => (
    <QueryClientProvider client={client}>
      <DistribuirEvidencia linea={linea} datos={datos} cuenta="cuenta" detalle="Aviso" aclaracion={false} enviar={enviar}
        avisoId={pendiente ? undefined : "aviso-vigente"} irANota={vi.fn()}
        soporteConRep={soporteConRep}
        expediente={(partidas, extracto) => <div data-extracto={extracto}>Expediente con {partidas.length} partidas</div>}
        soportePendiente={() => pendiente} />
    </QueryClientProvider>
  );
  libro.mockResolvedValue({ pagos });
  return { pagos, enviar, componente, datos };
}

it("abre la factura del proveedor en un cargo sin sugerir un REP ni un cobro", async () => {
  const { pagos, datos, enviar } = preparar([-40, -60]);
  const cargo = { ...linea, importe: -100 };
  libro.mockResolvedValue({ pagos: pagos.map(p => ({ ...p, tipo: "pago", monto: -p.monto, contraparte: "Naviera QA", embarque_id: "e-" + p.id })) });
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <DistribuirEvidencia linea={cargo} datos={{ ...datos, filas: [cargo] }} cuenta="cuenta" detalle="Orden"
      aclaracion={false} enviar={enviar} irANota={vi.fn()} />
  </QueryClientProvider></MemoryRouter>);
  expect(await screen.findByRole("link", { name: /Naviera QA · F0/ })).toHaveAttribute("href", "/compras/facturas/f0");
  expect(libro).toHaveBeenCalledWith(fecha, fecha, "organizacion");
  expect(screen.getByRole("link", { name: "Ver embarque de F0" })).toHaveAttribute("href", "/embarques/e-p0");
  expect(screen.queryByText(/REP Timbrado/)).not.toBeInTheDocument();
  expect(enviar).not.toHaveBeenCalled();
});

beforeEach(() => {
  libro.mockReset();
  vigente.mockReset().mockReturnValue(true);
});
const revisar = async () => fireEvent.click(await screen.findByRole("button", { name: "Revisar grupo 1" }));
const confirmar = () => screen.getByRole("button", { name: "Confirmar distribución completa de USD 100.00" });

it("lleva del candidato al cobro correcto sin registrar una segunda operación", async () => {
  const { componente, enviar } = preparar([100]);
  render(<MemoryRouter>{componente()}</MemoryRouter>);
  const enlace = await screen.findByRole("link", { name: /Cliente QA · F0 · REP Timbrado/ });
  expect(enlace).toHaveAttribute("href", "/facturacion/f0?tab=cobros#cobro-p0");
  expect(enviar).not.toHaveBeenCalled();
});

it("solo confirma una selección con expediente y revalida los cobros en la misma empresa", async () => {
  const { componente, enviar } = preparar();
  const { rerender } = render(componente(true));
  expect(screen.getByText("Expediente con 0 partidas")).toBeInTheDocument();
  await revisar();
  expect(libro).toHaveBeenCalledWith("2026-09-08", "2026-09-12", "organizacion");
  expect(screen.getByText(/Misma referencia/)).toBeInTheDocument();
  expect(screen.getByText("USD 40.00 + USD 60.00")).toBeInTheDocument();
  expect(screen.getByText("Expediente con 2 partidas")).toBeInTheDocument();
  expect(screen.getByText("Pendiente actual del PDF USD 100.00")).toBeInTheDocument();
  expect(screen.getByText("Por aplicar USD 0.00")).toBeInTheDocument();
  expect(screen.getByText("Disponible USD 0.00")).toBeInTheDocument();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "no coincide" } });
  expect(screen.getByText(/Con importe fuera del filtro: 2/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Quitar filtros" }));
  expect(screen.getByText("Pendiente en el banco").parentElement).toHaveTextContent(/Pendiente en el banco\s*USD 0.00/);
  expect(screen.getByText("Grupo seleccionado")).toBeVisible();
  expect(screen.getByText(/Completa el expediente/)).toBeInTheDocument();
  expect(confirmar()).toBeDisabled();
  expect(enviar).not.toHaveBeenCalled();
  rerender(componente());
  fireEvent.click(confirmar());
  await waitFor(() => expect(enviar).toHaveBeenCalledWith("confirmar", {
    modo: "remesa", expediente: true, avisoId: "aviso-vigente", partidas: [
      expect.objectContaining({ movimiento: "m0", importe: 40, versionSaldo: "s", versionLinea: "l" }),
      expect.objectContaining({ movimiento: "m1", importe: 60, versionSaldo: "s", versionLinea: "l" }),
    ],
  }));
  expect(libro).toHaveBeenCalledTimes(2);
});

it.each(["sugerido", "manual"])("revalida y envía el extracto del reparto %s con sus dos REP", async modo => {
  const manual = modo === "manual";
  const { componente, enviar } = preparar(manual ? Array(6).fill(50) : undefined, true);
  render(componente());
  if (manual) {
    await screen.findByText(/Búsqueda limitada/);
    for (const campo of screen.getAllByRole("spinbutton").slice(-2)) fireEvent.change(campo, { target: { value: "50" } });
  } else await revisar();
  const extracto = screen.getByText("Expediente con 2 partidas").getAttribute("data-extracto");
  expect(JSON.parse(extracto ?? "{}").pagos).toEqual((manual ? [4, 5] : [0, 1]).map(i => ({ id: "p" + i, rep: "P" + i, fecha })));
  fireEvent.click(confirmar());
  await waitFor(() => expect(enviar).toHaveBeenCalledWith("confirmar", expect.objectContaining({
    expediente: true, avisoId: "aviso-vigente", modo: "remesa", extracto,
  })));
  expect(libro).toHaveBeenCalledTimes(2);
});

it("permite una remesa en fechas distintas solo con el extracto y los REP originales", async () => {
  const { componente, datos, pagos, enviar } = preparar(undefined, true);
  datos.movimientos[1].fecha = pagos[1].fecha = "2026-09-12";
  render(componente());
  await revisar();
  expect(screen.getByText(/Fecha de pago ·/)).toHaveTextContent(/10.*12/);
  fireEvent.click(confirmar());
  await waitFor(() => expect(enviar).toHaveBeenCalledOnce());
  const solicitud = enviar.mock.calls[0][1];
  expect(JSON.parse(solicitud.extracto).pagos.map((p: { fecha: string }) => p.fecha)).toEqual([fecha, "2026-09-12"]);
  expect(solicitud.partidas).toHaveLength(2);
});

it("no habilita fechas distintas con un aviso del cliente existente", async () => {
  const { componente, datos, pagos, enviar } = preparar();
  datos.movimientos[1].fecha = pagos[1].fecha = "2026-09-09";
  pagos[0].folio_rep = "P0";
  pagos[1].folio_rep = "P1";
  render(componente());
  await revisar();
  expect(confirmar()).toBeDisabled();
  expect(enviar).not.toHaveBeenCalled();
});

it("bloquea un extracto si al releer un REP deja de estar timbrado aunque el importe siga cuadrando", async () => {
  const { componente, enviar, pagos } = preparar(undefined, true);
  render(componente());
  await revisar();
  expect(confirmar()).toBeEnabled();
  libro.mockResolvedValue({ pagos: [pagos[0], { ...pagos[1], estado_rep: "Pendiente" }] });
  fireEvent.click(confirmar());
  expect(await screen.findByText(/Completa el expediente/)).toBeVisible();
  expect(confirmar()).toBeDisabled();
  expect(enviar).not.toHaveBeenCalled();
});

it("inhabilita una selección que cambió antes de confirmar y permite limpiarla", async () => {
  const { componente, enviar, pagos } = preparar();
  render(componente());
  await revisar();
  libro.mockResolvedValue({ pagos: [pagos[0], { ...pagos[1], documento_id: "otra" }] });
  fireEvent.click(confirmar());
  expect(await screen.findByText(/Cambió el grupo/)).toBeInTheDocument();
  expect(confirmar()).toBeDisabled();
  expect(enviar).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Limpiar reparto" }));
  expect(screen.getByText("Por aplicar USD 100.00")).toBeInTheDocument();
});

it("cancela si cambió la sesión mientras se consultaba el libro", async () => {
  const { componente, enviar } = preparar();
  render(componente());
  await revisar();
  vigente.mockReturnValue(false);
  fireEvent.click(confirmar());
  await waitFor(() => expect(vigente).toHaveBeenCalled());
  expect(enviar).not.toHaveBeenCalled();
});

it("conserva la distribución manual y advierte el remanente del auxiliar aunque falle la consulta", async () => {
  const { componente, enviar } = preparar([100.5]);
  libro.mockRejectedValue(new Error("Sin libro"));
  render(componente(true));
  expect(await screen.findByText(/No se pudo consultar/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Aplicar USD 100.00" }));
  expect(screen.getByText("Por aplicar USD 0.00")).toBeInTheDocument();
  expect(screen.getByText("Disponible USD 0.50")).toBeInTheDocument();
  expect(screen.getByText(/Revisar diferencia/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Vincular abono por USD 100.00" }));
  expect(enviar).toHaveBeenCalledWith("confirmar", {
    modo: "remesa", partidas: [expect.objectContaining({ movimiento: "m0", importe: 100 })],
  });
});

it("señala empates y búsquedas limitadas sin completar el formulario", async () => {
  const { componente, enviar } = preparar(Array(6).fill(50));
  render(componente());
  expect(await screen.findByText(/Hay varias combinaciones/)).toBeInTheDocument();
  expect(screen.getByText(/Búsqueda limitada/)).toBeInTheDocument();
  expect(screen.getByText("Sin selección")).toBeInTheDocument();
  expect(enviar).not.toHaveBeenCalled();
});

it("permite los integrantes con cuenta solo en el apunte de lote, sin mezclar otra cuenta", async () => {
  const { componente, pagos } = preparar([100]);
  const pago = { ...pagos[0], cuenta_bancaria_id: null, lote_id: "lote", monto: 50 };
  libro.mockResolvedValue({ pagos: [
    pago, { ...pago, id: "p1", documento_id: "f1", documento_folio: "F1" },
    { ...pago, id: "p2", cuenta_bancaria_id: "otra" },
  ] });
  render(componente());
  await revisar();
  expect(screen.getByText("Cliente QA · F0, F1")).toBeInTheDocument();
  expect(screen.getByText("Expediente con 1 partidas")).toBeInTheDocument();
});

it.each([[20, 30, 50], [10, 10, 15, 15, 20, 30]])("restaurar un grupo a mano conserva el aviso y la ruta de expediente (%j)", async (...valores) => {
  const { componente, enviar } = preparar(valores);
  const vista = render(componente(true));
  await revisar();
  const [campo] = screen.getAllByRole("spinbutton");
  fireEvent.change(campo, { target: { value: "1" } });
  fireEvent.change(campo, { target: { value: String(valores[0]) } });
  expect(screen.getByText(/Completa el expediente/)).toBeVisible();
  expect(confirmar()).toBeDisabled();
  expect(enviar).not.toHaveBeenCalled();
  vista.rerender(componente(false));
  fireEvent.click(confirmar());
  await waitFor(() => expect(enviar).toHaveBeenCalledWith("confirmar", expect.objectContaining({
    expediente: true, avisoId: "aviso-vigente", modo: "remesa",
  })));
  expect(enviar.mock.calls[0][1].partidas).toHaveLength(valores.length);
});

it("exige el aviso por composición aunque falle el libro y excluye apuntes que dejaron de ser elegibles", async () => {
  const { componente, enviar, datos } = preparar([50, 50]);
  datos.movimientos = datos.movimientos.map(m => ({ ...m, cobros: 1 }));
  libro.mockRejectedValue(new Error("sin consulta"));
  const vista = render(componente(true));
  await screen.findByText(/No se pudo consultar/);
  for (const campo of screen.getAllByRole("spinbutton")) fireEvent.change(campo, { target: { value: "50" } });
  expect(confirmar()).toBeDisabled();
  expect(screen.getByText(/Completa el expediente/)).toBeVisible();
  datos.movimientos[1].elegible = false;
  vista.rerender(componente(true));
  expect(screen.getByRole("alert")).toHaveTextContent(/dejó de estar disponible/);
  expect(enviar).not.toHaveBeenCalled();
});

it("un apunte ignorado con referencia distinta no activa el vínculo ni el alta", async () => {
  const { componente, datos } = preparar([100]);
  datos.movimientos[0] = { ...datos.movimientos[0], estadoConciliacion: "Ignorado", motivoIgnorar: "Sin identidad", referencia: "Otra" };
  render(componente());
  expect(await screen.findByText(/Ignorado · Revisar motivo/)).toBeVisible();
  expect(screen.getByText(/Sin identidad/)).toHaveTextContent(/Comprueba el ordenante/);
  expect(screen.queryByRole("spinbutton")).toBeNull();
});

it("distingue el cuadre interno del exceso sobre el banco y conserva un ajuste ignorado", async () => {
  const { componente, datos, pagos } = preparar([100.5]);
  datos.movimientos[0] = { ...datos.movimientos[0], tipoRegistro: "lote_cobro", cobros: 2 };
  datos.movimientos.push({ ...datos.movimientos[0], id: "aj", importe: -0.50, estadoConciliacion: "Ignorado" });
  libro.mockResolvedValue({ pagos: [{ ...pagos[0], monto: 50, lote_id: "L" },
    { ...pagos[0], id: "p1", monto: 50.5, lote_id: "L" }] });
  render(componente(true));
  expect(await screen.findByText("Cuadra internamente")).toBeVisible();
  expect(screen.getByText("El lote excede al banco")).toBeVisible();
  expect(screen.getByText("+USD 0.50")).toBeVisible();
  expect(screen.getByText(/No se compensa automáticamente/)).toHaveTextContent(/Ignorado/);
  fireEvent.click(screen.getByRole("button", { name: "Aplicar USD 100.00" }));
  expect(screen.getByRole("button", { name: "Vincular abono por USD 100.00" })).toBeDisabled();
});
