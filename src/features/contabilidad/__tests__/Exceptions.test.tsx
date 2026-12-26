import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { Suspense } from "react";
import { AssignedExceptions } from "../index";
import { Exceptions } from "../Exceptions";
import { bridgeKeys } from "../queryKeys";

const { bridge } = vi.hoisted(() => ({ bridge: vi.fn() }));
vi.mock("../services/bridge", () => ({ bridge }));
vi.mock("@/hooks/shared/useOrgActiva", () => ({ useOrgActiva: () => ({ organizationId: "org" }) }));
afterEach(() => { cleanup(); bridge.mockReset(); });

const id = "a40d5121-2892-427c-ac3a-c42344ef03d4";
const row = {
  id, source: id, shipmentId: id, reference: "Mi expediente", kind: "purchase", version: 2,
  status: "blocked", stage: "open", revision: 3, area: "operaciones", suggestion: "Adjunta PDF", reason: "PDF ausente",
};
const owners = [{ id: "me", name: "Yo", role: "contador" }, { id: "op", name: "Ana", role: "operador" }];
const list = { canManage: true, total: 27, pageSize: 25, userId: "me", rows: [row], owners };
function mount(ops = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(<MemoryRouter><QueryClientProvider client={client}>
    {ops ? <Suspense fallback={null}><AssignedExceptions /></Suspense> : <Exceptions org="org" />}
  </QueryClientProvider></MemoryRouter>);
  return client;
}
const button = (name: string) => screen.findByRole("button", { name });
const click = async (name: string) => fireEvent.click(await button(name));
const select = async (name: string, optionLabel: string) => {
  fireEvent.keyDown(screen.getByRole("combobox", { name }), { key: "ArrowDown" });
  fireEvent.keyDown(await screen.findByRole("option", { name: optionLabel }), { key: "Enter" });
};

describe("Excepciones de LibreCarga", () => {
  it("filtra en el servidor, vuelve al inicio y mantiene el ámbito de la organización", async () => {
    bridge.mockResolvedValue(list);
    mount();
    await click("Siguiente");
    expect(bridge).toHaveBeenLastCalledWith("org", "exceptions", expect.objectContaining({ page: 1 }));
    await click("Anterior");
    await select("Área", "Operaciones");
    await select("Responsable", "Mis pendientes");
    await select("Seguimiento", "Listo para comprobar");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "  BL  " } });
    await click("Buscar");
    expect(bridge).toHaveBeenLastCalledWith("org", "exceptions",
      { area: "operaciones", owner: "mine", stage: "verify", search: "BL", page: 0 });
    await click("Limpiar");
    expect(screen.getByRole("searchbox")).toHaveValue("");
    await click("Actualizar casos");
    expect(bridge).toHaveBeenLastCalledWith("org", "exceptions", expect.objectContaining({ area: "all" }));
  });
  it("asigna con la revisión observada y actualiza el caso ante un conflicto", async () => {
    const taken = { ...row, ownerId: "me", ownerName: "Yo", revision: 4 };
    let changed = false;
    bridge.mockImplementation(async (_org, action) => {
      if (action === "exception-action") {
        changed = true;
        throw new Error("El caso cambió");
      }
      return changed ? { ...list, rows: [taken] } : list;
    });
    mount();
    await click("Gestionar caso");
    expect(await button("Asignar")).toBeDisabled();
    await select("Asignar a", "Ana");
    await click("Asignar");
    expect(bridge).toHaveBeenCalledWith("org", "exception-action", { operation: "assign", id, revision: 3, owner: "op" });
    expect(await screen.findByRole("alert")).toHaveTextContent("El caso cambió");
    expect(await button("Asignar")).toBeDisabled();
    expect(screen.getByRole("link", { name: "Abrir factura de proveedor" })).toHaveAttribute("href", "/compras/facturas/"+id);
    await click("Quitar responsable");
    await waitFor(() => expect(bridge).toHaveBeenCalledWith("org", "exception-action", { operation: "unassign", id, revision: 4 }));
    await click("Ocultar detalle");
    expect(screen.queryByText("Iniciar")).toBeNull();
  });
  it("no ofrece operadores en casos sin un expediente y no permite cerrar manualmente", async () => {
    bridge.mockResolvedValue({ ...list, rows: [{ ...row, shipmentId: null, kind: "sale" }] });
    mount();
    await click("Gestionar caso");
    expect(screen.queryByRole("combobox", { name: "Asignar a" })).toBeNull();
    expect(screen.getByRole("link", { name: "Abrir factura de venta" })).toHaveAttribute("href", "/facturacion/"+id);
    expect(screen.queryByText("Resolver")).toBeNull();
    await click("Tomar caso");
    expect(await screen.findByText("Seguimiento actualizado.")).toBeVisible();
    expect(bridge).toHaveBeenCalledWith("org", "exception-action", { operation: "take", id, revision: 3 });
  });
  it("conserva la bitácora paginada de un caso cerrado sin permitir editar", async () => {
    bridge.mockImplementation(async (_org, action, args) => action === "exceptions"
      ? { ...list, rows: [{ ...row, stage: "closed", ownerId: "me" }] }
      : { total: 26, pageSize: 25, rows: [{ eventId: id, version: 1, revision: 2,
        action: args.page ? "take" : "linked", ownerName: "Ana", stage: "closed", createdAt: "2026-05-02T00:00:00Z" }] });
    mount();
    await click("Gestionar caso");
    expect(screen.queryByText("Quitar responsable")).toBeNull();
    await click("Ver bitácora");
    const log = await screen.findByRole("region", { name: "Bitácora de seguimiento" });
    expect(log).toHaveTextContent("Cotejado");
    await click("Más antiguas");
    const older = await screen.findByRole("region", { name: "Bitácora de seguimiento" });
    expect(await within(older).findByText(/Tomó el caso/)).toBeVisible();
    await click("Más recientes");
    await screen.findByText(/Cotejado/);
    await click("Ocultar bitácora");
    expect(screen.queryByRole("region", { name: "Bitácora de seguimiento" })).toBeNull();
  });
  it.each([["open", "Iniciar", "work"], ["working", "Listo para comprobar", "verify"], ["verify", "Reabrir", "reopen"]])(
    "restringe Operaciones a los expedientes propios en %s", async (stage, start, operation) => {
      bridge.mockResolvedValue({ ...list, total: 1, canManage: false, rows: [{ ...row, stage, ownerId: "op" }] });
      mount(true);
      await click("Gestionar caso");
      expect(bridge).toHaveBeenCalledWith("org", "exceptions", expect.objectContaining({ owner: "mine" }));
      expect(screen.queryByText(/PDF ausente|Ver bitácora|Tomar caso|Ver movimiento/)).toBeNull();
      expect(screen.getByRole("link")).toHaveAttribute("href", "/embarques/"+id);
      await click(start);
      await waitFor(() => expect(bridge).toHaveBeenCalledWith("org", "exception-action", { operation, id, revision: 3 }));
    });
  it("las empresas independientes no muestran panel operativo", async () => {
    bridge.mockResolvedValue({ linked: false, rows: [], total: 0 });
    const client = mount(true);
    await waitFor(() => expect(client.getQueriesData({ queryKey: bridgeKeys.exceptions("org") })[0][1]).toBeTruthy());
    expect(screen.queryByRole("region")).toBeNull();
  });
  it("permite consultar de nuevo si falla la lectura", async () => {
    bridge.mockRejectedValueOnce(new Error("No disponible")).mockResolvedValue({ ...list, total: 0, rows: [] });
    mount();
    expect(await screen.findByRole("alert")).toHaveTextContent("No disponible");
    await click("Actualizar casos");
    expect(await screen.findByText(/No hay casos/)).toBeVisible();
  });
});
