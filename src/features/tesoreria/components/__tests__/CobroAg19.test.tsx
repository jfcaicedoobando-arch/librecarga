import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import { useClienteDocumentos } from "@/features/cliente/hooks/useClienteDocumentos";
import type { PropuestaAg19 } from "@/services/ag19";
import type { Apunte, Linea } from "../../domain/evidencia";
import { AccesoCobro } from "../ag19/AccesoCobro";
import { CobroAg19 } from "../ag19/CobroAg19";
import { ApuntesExcluidos } from "../ApuntesExcluidos";

const api = vi.hoisted(() => ({
  prepararAg19: vi.fn(), leerAg19: vi.fn(), confirmarAg19: vi.fn(), consultarAg19: vi.fn(), descargarAvisoAg19: vi.fn(),
  mensajeAg19: (error: Error) => error.message,
}));
const actualizar = vi.hoisted(() => vi.fn());
const sesion = vi.hoisted(() => ({ rol: "contador", errorClientes: false }));
vi.mock("@/services/ag19", () => api);
vi.mock("@/lib/auth/authOperationScope", () => ({
  captureAuthDataScope: () => ({ organizationId: "org", userId: "usuario", generation: 4, role: sesion.rol,
    assertCurrent: () => undefined, isCurrent: () => true }),
}));
vi.mock("@/lib/contexts/OrganizationContext", () => ({ useOrganization: () => ({ organization: { nombre: "Elogistix" } }) }));
vi.mock("@/features/cliente/hooks", () => ({
  useClientesForSelect: () => ({ isSuccess: true, isError: sesion.errorClientes, refetch: actualizar,
    data: [{ id: "c", nombre: "Empresa de ensayo" }] }),
}));
vi.mock("@/features/cliente/hooks/useClienteDocumentos", () => ({
  useClienteDocumentos: vi.fn(() => ({ isSuccess: true, refetch: actualizar,
    data: [{ id: "d", cliente_id: "c", nombre: "Ejemplo.xml" }, { id: "otra", cliente_id: "otra", nombre: "Otro.xml" }] })),
}));

const cuenta = { id: "cuenta", organization_id: "org", banco: "BBVA", moneda: "USD", numero_cuenta: "5614" };
const l: Linea = { id: "linea", fecha: "2026-08-04", concepto: "Abono", referencia: "PRUEBA", importe: 100, saldo: null,
  archivo: "ensayo.pdf", ocurrencia: 1, revision: null, vinculos: [], statementId: "pdf", version: 1 };
const m: Apunte = { id: "apunte", fecha: l.fecha, concepto: "Conciliación en revisión", referencia: "01", importe: 100,
  aplicado: 0, version: "v1", tipoRegistro: "otro", estadoConciliacion: "Ignorado", motivoIgnorar: "Pendiente de aviso" };
const p: PropuestaAg19 = { id: "propuesta", cuenta: cuenta.id, linea: l.id, fecha: l.fecha, moneda: "USD",
  importe: l.importe, modo: "historico", movimiento: null, cliente: "c", nombreCliente: "Empresa de ensayo", tipoCambio: 17,
  referencia: l.referencia, referenciaMovimiento: null, motivo: "Anexo del banco", saldo: 15, efecto: 100,
  vence: new Date(Date.now() + 600000).toISOString(), revision: "1", bloqueo: null, acuse: null, facturas: [
    { folio: "1", uuid: "uno", subtotal: 50, iva: 8, total: 58, totalMigrado: 50, estado: "trunca", bloqueo: null },
    { folio: "2", uuid: "dos", subtotal: 42, iva: 0, total: 42, totalMigrado: null, estado: "ausente", bloqueo: null },
  ] };
const acuse = { movimiento: "apunte", aplicacion: "aplicacion" };
const editar = vi.fn();
const boton = (name: string) => screen.getByRole("button", { name });
const pulsar = (name: string) => fireEvent.click(boton(name));
const llenar = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const marcar = (name: RegExp) => fireEvent.click(screen.getByRole("checkbox", { name }));
const aviso = new File(["%PDF-1.4"], "prueba.pdf", { type: "application/pdf" });
function adjuntar(pdf = aviso) {
  fireEvent.change(screen.getByLabelText(/Aviso del ordenante/), { target: { files: [pdf] } });
}
function montar(movimientos: Apunte[] = [], mcp = false, linea = l) {
  const cliente = new QueryClient();
  const datos = { movimientos, moneda: "USD", cierre: null, filas: [linea] };
  return render(<MemoryRouter initialEntries={[mcp ? "/?ag19=propuesta&linea=linea" : "/"]}>
    <QueryClientProvider client={cliente}>
      <CobroAg19 cuenta={cuenta.id} datosCuenta={cuenta} datos={datos} editar={editar} ocupado={false} editable linea={linea}>
        {abrir => abrir && <>
          <AccesoCobro abrir={abrir} linea={linea} movimientos={movimientos} />
          <ApuntesExcluidos abrir={abrir} linea={linea} moneda="USD"
            apuntes={movimientos.filter(mov => mov.estadoConciliacion === "Ignorado")} />
        </>}
      </CobroAg19>
    </QueryClientProvider>
  </MemoryRouter>);
}

beforeEach(() => {
  vi.clearAllMocks();
  sesion.rol = "contador";
  sesion.errorClientes = false;
});

it("impide leer la liga con permiso limitado a la revisión del banco", () => {
  sesion.rol = "tesorero";
  montar([], true);
  expect(api.leerAg19).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: /ERP anterior/ })).toBeNull();
});

it("ofrece reintentar cuando el catálogo de clientes falla", async () => {
  sesion.errorClientes = true;
  montar();
  pulsar("Cobro del ERP anterior");
  fireEvent.click(await screen.findByRole("button", { name: "Reintentar" }));
  expect(actualizar).toHaveBeenCalled();
});

it("prepara con XML del cliente, conserva la clave al reintentar y confirma sólo con el soporte completo", async () => {
  api.prepararAg19.mockRejectedValueOnce(new Error("Reintentar")).mockResolvedValueOnce(p);
  api.confirmarAg19.mockResolvedValueOnce({ ...p, acuse });
  montar();
  pulsar("Cobro del ERP anterior");
  await screen.findByRole("searchbox");
  llenar("Buscar cliente del depósito", "ensayo");
  pulsar("Empresa de ensayo");
  pulsar("Cambiar cliente");
  llenar("Buscar cliente del depósito", "ensayo");
  pulsar("Empresa de ensayo");
  expect(useClienteDocumentos).toHaveBeenCalledWith("c");
  expect(screen.queryByText("Otro.xml")).toBeNull();
  marcar(/Ejemplo.xml/);
  pulsar("Actualizar lista de XML");
  expect(actualizar).toHaveBeenCalled();
  marcar(/Ejemplo.xml/);
  llenar("Tipo de cambio del cobro", "17");
  llenar("Motivo y referencia del soporte", p.motivo);
  pulsar("Preparar propuesta");
  expect(await screen.findByText("Reintentar")).toBeVisible();
  pulsar("Preparar propuesta");
  expect(await screen.findByText(/Diferencia USD 8.00 de IVA/)).toBeVisible();
  expect(screen.getByText(/Saldo al 31 de agosto/)).toHaveTextContent("USD 15.00 → USD 115.00");
  expect(api.prepararAg19.mock.calls[0]).toEqual(api.prepararAg19.mock.calls[1]);
  expect(api.prepararAg19).toHaveBeenCalledWith(expect.objectContaining({ documentos: ["d"], cliente: "c", tipoCambio: 17 }));
  adjuntar(new File([], "vacio.pdf", { type: "application/pdf" }));
  expect(screen.getByText(/Elige un PDF/)).toBeVisible();
  adjuntar();
  marcar(/Verifiqué el ordenante/);
  expect(boton("Autorizar cobro histórico")).toBeDisabled();
  marcar(/Comprobé identidad/);
  pulsar("Autorizar cobro histórico");
  expect(await screen.findByText(/Abono documentado/)).toBeVisible();
  expect(api.confirmarAg19).toHaveBeenCalledWith(p, aviso, { ordenante: true, fiscal: true });
  expect(editar).toHaveBeenLastCalledWith(false);
  pulsar("Volver a la línea bancaria");
  expect(boton("Cobro del ERP anterior")).toBeVisible();
});

it("conserva el apunte ignorado y presenta las dos referencias sin crear otro abono", async () => {
  const propuesta = { ...p, modo: "ignorado", cliente: null, nombreCliente: null, tipoCambio: null, movimiento: m.id,
    referenciaMovimiento: m.referencia, conceptoIgnorado: m.concepto, motivoIgnorar: m.motivoIgnorar, facturas: [], efecto: 0 };
  api.prepararAg19.mockResolvedValueOnce({ ...propuesta, movimiento: "otro" }).mockResolvedValueOnce(propuesta);
  api.confirmarAg19.mockResolvedValueOnce({ ...propuesta, acuse });
  montar([m]);
  expect(screen.queryByText("Cobro del ERP anterior")).toBeNull();
  pulsar("Ignorado · Revisar motivo");
  pulsar("Revisar reactivación y vínculo");
  await screen.findByText(/Motivo anterior/);
  llenar("Motivo y referencia del soporte", p.motivo);
  pulsar("Preparar propuesta");
  expect(await screen.findByText("AG19_CAMBIO")).toBeVisible();
  pulsar("Preparar propuesta");
  await screen.findByText(/Referencias distintas/);
  expect(screen.getByText("Concepto original · Conciliación en revisión")).toBeVisible();
  expect(screen.getByText("Motivo anterior · Pendiente de aviso")).toBeVisible();
  expect(api.prepararAg19).toHaveBeenCalledWith(expect.objectContaining({ movimiento: m.id }));
  expect(screen.getByText(/sin aumentar el auxiliar/)).toBeVisible();
  adjuntar();
  marcar(/Verifiqué el ordenante/);
  pulsar("Reactivar y vincular apunte");
  expect(await screen.findByText(/Abono documentado/)).toBeVisible();
  expect(api.confirmarAg19).toHaveBeenCalledWith(propuesta, aviso, { ordenante: true, fiscal: false });
});

it("descarta una liga de otra cuenta y vuelve a consultar sin autorizar una propuesta vencida", async () => {
  api.leerAg19.mockResolvedValueOnce({ ...p, cuenta: "ajena" }).mockResolvedValueOnce({ ...p, vence: "2020-01-01" });
  montar([], true);
  expect(await screen.findByText("AG19_CAMBIO")).toBeVisible();
  pulsar("Volver a consultar");
  expect(await screen.findByText(/La propuesta venció/)).toBeVisible();
  expect(api.confirmarAg19).not.toHaveBeenCalled();
});

it("consulta el historial y descarga sólo el aviso del acuse", async () => {
  api.consultarAg19.mockResolvedValueOnce([p, { ...p, id: "confirmada", acuse }]);
  montar([], false, { ...l, vinculos: [{ id: "v", movimiento: "mov", importe: 100, motivo: "Archivo" }] });
  fireEvent.click(await screen.findByText("Ver aplicaciones y aviso"));
  pulsar("Descargar aviso");
  await waitFor(() => expect(api.descargarAvisoAg19).toHaveBeenCalledWith("confirmada"));
});

it("ofrece reutilizar sólo un apunte pendiente sin vínculos", () => {
  const activo = { ...m, estadoConciliacion: "Pendiente" as const };
  montar([activo]);
  expect(boton("Revisar cobro del ERP anterior con este apunte")).toBeEnabled();
});

it("oculta la captura si el importe y la referencia bancaria ya aparecen en otra fecha", () => {
  const otro = { ...m, fecha: "2026-08-01", estadoConciliacion: "Pendiente" as const, referencia: " prueba " };
  montar([otro]);
  expect(screen.queryByRole("button", { name: /ERP anterior/ })).toBeNull();
});
