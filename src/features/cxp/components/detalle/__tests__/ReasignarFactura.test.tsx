import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import type { FacturaCxP } from "../../../types";
import { decidirReasignacion, revisarReasignacion } from "../../../services/reasignarFactura";
import { ReasignarFactura } from "../ReasignarFactura";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/services/conciliacion2027", () => ({ clienteConciliacion: () => ({ rpc }) }));
vi.mock("@/hooks/shared/useOrgFilter", () => ({ useOrgFilter: () => ({ orgListo: true, organizationId: "org" }) }));
vi.mock("@/lib/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "yo" }, effectiveRole: "contador" }) }));
vi.mock("@/lib/auth/authOperationScope", () => ({ captureAuthOperationScope: () => ({ isCurrent: () => true }) }));
vi.mock("../../../hooks/usePagosProveedor", () => ({ invalidatePagoProveedorQueries: vi.fn() }));
const costos = vi.hoisted(() => vi.fn());
vi.mock("../../../hooks/useConceptosCostoAbiertos", () => ({ useConceptosCostoAbiertos: costos }));
vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children }: {
    value: string; onValueChange: (id: string) => void; children: React.ReactNode;
  }) => <select id="reasignar-costo" value={value} onChange={e => onValueChange(e.target.value)}>
    <option value="">Elige</option>{children}
  </select>,
  SelectContent: ({ children }: { children: React.ReactNode }) => children,
  SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) => <option value={value}>{children}</option>,
  SelectTrigger: () => null, SelectValue: () => null,
}));

const id = "b00ba064-1904-44ab-9d31-317f4a2aead1";
const motivo = "Constancia del proveedor y BL master coinciden con el embarque de destino.";
const resumen = {
  estado: "propuesta", version: "f".repeat(64), factura: "b00ba064-1904-44ab-9d31-317f4a2aead2",
  origen: "b00ba064-1904-44ab-9d31-317f4a2aead3", destino: "b00ba064-1904-44ab-9d31-317f4a2aead4",
  costoOrigen: "b00ba064-1904-44ab-9d31-317f4a2aead5", costo: "b00ba064-1904-44ab-9d31-317f4a2aead6",
  expedienteOrigen: "ELIMP90210", expedienteDestino: "ELIMP90263", conceptoOrigen: "Flete A", conceptoDestino: "Flete B",
  blOrigen: "M001", blDestino: "M002", houseOrigen: "H001", houseDestino: "H001",
  contenedorOrigen: "C001", contenedorDestino: "C002", folio: "FP-090095", folioProveedor: "H001", proveedor: "Pruebas",
  moneda: "USD", importe: 4303, total: 4303, saldo: 0, adjuntos: 1, porRevisar: 1,
};
const propuesta = {
  id, accion: "reasignar", estado: "pendiente", version: "e".repeat(64), resumen,
  datos: { factura: resumen.factura, destino: resumen.destino, motivo },
};

function mostrar(solicitud: string | null = id) {
  const factura = { id: resumen.factura, embarque_id: resumen.origen, proveedor_id: "prov", subtotal: 4303, moneda: "USD" } as FacturaCxP;
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <ReasignarFactura factura={factura} solicitud={solicitud} />
  </QueryClientProvider></MemoryRouter>);
}

beforeEach(() => {
  rpc.mockReset();
  costos.mockReset().mockReturnValue({ data: [] });
});

it("muestra los dos embarques y el ajuste, y exige revisión antes de aprobar la versión MCP", async () => {
  rpc.mockResolvedValueOnce({ data: propuesta }).mockResolvedValueOnce({ data: { ...resumen, estado: "registrado" } });
  mostrar();
  const boton = await screen.findByRole("button", { name: "Reasignar y aprobar factura" });
  expect(screen.getByText("ELIMP90263")).toHaveAttribute("href", "/embarques/" + resumen.destino);
  expect(screen.getByText("ELIMP90210")).toBeVisible();
  expect(screen.getByText(/mismo BL house/)).toBeVisible();
  expect(screen.getByText(/El ajuste se conserva/)).toBeVisible();
  expect(screen.getByText(/Revisa la utilidad de ambos embarques/)).toHaveTextContent("Los envíos a LibrePaq siguen en pausa");
  expect(screen.getByRole("link", { name: "buzón" })).toHaveAttribute("href", "/compras/buzon");
  expect(boton).toBeDisabled();
  expect(rpc).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(boton);
  expect(await screen.findByText(/Factura reasignada y aprobada/)).toBeVisible();
  expect(rpc).toHaveBeenLastCalledWith("ag06_propuesta", {
    p_id: id, p_version: propuesta.version, p_accion: "aprobar", p_factura: null,
  });
});

it("admite rechazo explícito sin ejecutar la operación", async () => {
  rpc.mockResolvedValueOnce({ data: propuesta }).mockResolvedValueOnce({ data: { estado: "rechazada" } });
  mostrar();
  fireEvent.click(await screen.findByRole("button", { name: "Rechazar propuesta" }));
  expect(await screen.findByText(/Propuesta rechazada/)).toBeVisible();
  expect(rpc).toHaveBeenLastCalledWith("ag06_propuesta", expect.objectContaining({ p_accion: "rechazar" }));
});

it("bloquea la propuesta de otra factura sin mostrar sus datos", async () => {
  rpc.mockResolvedValueOnce({ data: { ...propuesta, datos: { ...propuesta.datos, factura: id } } });
  mostrar();
  expect(await screen.findByRole("alert")).toHaveTextContent("no corresponde");
  expect(screen.queryByText("ELIMP90210")).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
});

it("no permite decidir propuestas caducadas", async () => {
  rpc.mockResolvedValueOnce({ data: { ...propuesta, estado: "desactualizada" } });
  mostrar();
  expect(await screen.findByText(/Propuesta desactualizada/)).toBeVisible();
  expect(screen.queryByRole("checkbox")).toBeNull();
});

it("previsualiza sin escribir y exige la versión de la revisión en el flujo manual", async () => {
  rpc.mockResolvedValueOnce({ data: resumen }).mockResolvedValueOnce({ error: { message: "AG06_REASIGNAR_VERSION" } });
  const vista = await revisarReasignacion({ factura: resumen.factura, destino: resumen.destino, costo: resumen.costo });
  expect(rpc).toHaveBeenLastCalledWith("ag06_reasignar", expect.objectContaining({
    p_costo: resumen.costo, p_version: null, p_intento: null, p_motivo: null,
  }));
  await expect(decidirReasignacion(vista, true, motivo, id)).rejects.toThrow("Cambiaron los datos");
  expect(rpc).toHaveBeenLastCalledWith("ag06_reasignar", expect.objectContaining({
    p_costo: resumen.costo, p_version: resumen.version, p_intento: id, p_motivo: motivo,
  }));
});

const entrada = { factura: resumen.factura, destino: resumen.destino, costo: resumen.costo };
const costo = {
  id: resumen.costo, embarque_id: resumen.destino, embarque_expediente: resumen.expedienteDestino,
  concepto: "Flete B", moneda: "USD", monto: 4303,
};

it("filtra por costo, exige motivo, borra la confirmación al editar y conserva el intento tras un fallo", async () => {
  costos.mockReturnValue({ data: [
    costo, { ...costo, id: "origen", embarque_id: resumen.origen },
    { ...costo, id: "mxn", moneda: "MXN" }, { ...costo, id: "diferente", monto: 4310 },
  ] });
  rpc.mockResolvedValueOnce({ data: resumen }).mockResolvedValueOnce({ error: { message: "detalle interno" } })
    .mockResolvedValueOnce({ data: { ...resumen, estado: "registrado" } });
  mostrar(null);
  fireEvent.click(screen.getByRole("button", { name: "Reasignar embarque" }));
  expect(costos).toHaveBeenLastCalledWith("prov", "org");
  expect(screen.getAllByRole("option")).toHaveLength(2);
  fireEvent.change(screen.getByRole("combobox"), { target: { value: resumen.costo } });
  const boton = await screen.findByRole("button", { name: "Reasignar y aprobar factura" });
  const check = screen.getByRole("checkbox");
  fireEvent.click(check);
  expect(boton).toBeDisabled();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: motivo } });
  expect(check).not.toBeChecked();
  fireEvent.click(check);
  fireEvent.click(boton);
  expect(await screen.findByRole("alert")).toHaveTextContent("Consulta la factura");
  expect(screen.queryByText(/detalle interno/)).toBeNull();
  fireEvent.click(boton);
  expect(await screen.findByText(/Factura reasignada y aprobada/)).toBeVisible();
  expect(rpc.mock.calls[1]).toEqual(rpc.mock.calls[2]);
  expect(rpc.mock.calls[1][1].p_intento).toBeTruthy();
});

it("no ofrece destino ante errores y permite volver a consultar o cancelar sin ejecutar", () => {
  const refetch = vi.fn();
  costos.mockReturnValue({ isError: true, refetch });
  mostrar(null);
  fireEvent.click(screen.getByRole("button", { name: "Reasignar embarque" }));
  fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
  expect(refetch).toHaveBeenCalledOnce();
  costos.mockReturnValue({ data: [] });
  fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  fireEvent.click(screen.getByRole("button", { name: "Reasignar embarque" }));
  expect(screen.getByText(/Sin costos pendientes/)).toBeVisible();
  expect(rpc).not.toHaveBeenCalled();
});

it("exige abrir ambos embarques y comprueba el destino de una revisión nueva", async () => {
  costos.mockReturnValue({ data: [costo] });
  rpc.mockResolvedValueOnce({ error: { message: "AG06_EMBARQUES_NO_DISPONIBLES" } })
    .mockResolvedValueOnce({ data: { ...resumen, costo: id } });
  mostrar(null);
  fireEvent.click(screen.getByRole("button", { name: "Reasignar embarque" }));
  fireEvent.change(screen.getByRole("combobox"), { target: { value: resumen.costo } });
  expect(await screen.findByRole("alert")).toHaveTextContent("solicita su reapertura");
  fireEvent.click(screen.getByRole("button", { name: "Volver a revisar" }));
  expect(await screen.findByText(/La propuesta no corresponde/)).toBeVisible();
  expect(screen.queryByRole("checkbox")).toBeNull();
});

it("rechaza instantáneas inválidas y acuses que confirman otro destino", async () => {
  rpc.mockResolvedValueOnce({ data: { ...resumen, saldo: 1 } }).mockResolvedValueOnce({ data: resumen })
    .mockResolvedValueOnce({ data: { ...resumen, destino: id, estado: "registrado" } });
  await expect(revisarReasignacion(entrada)).rejects.toThrow("no corresponde");
  const vista = await revisarReasignacion(entrada);
  await expect(decidirReasignacion(vista, false, motivo, id)).rejects.toThrow("no está pendiente");
  await expect(decidirReasignacion(vista, true, motivo, id)).rejects.toThrow("No se pudo verificar");
  expect(rpc).toHaveBeenCalledTimes(3);
});

it("impide decidir por segunda vez una propuesta ya resuelta", async () => {
  rpc.mockResolvedValueOnce({ data: { ...propuesta, estado: "registrada" } });
  const vista = await revisarReasignacion({ solicitud: id, factura: resumen.factura });
  await expect(decidirReasignacion(vista, true, motivo, id)).rejects.toThrow("no está pendiente");
  expect(rpc).toHaveBeenCalledOnce();
});
