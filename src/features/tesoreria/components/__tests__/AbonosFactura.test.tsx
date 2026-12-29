import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import { CobroEnTesoreria } from "../CobroEnTesoreria";
import { enlaceAbono } from "../../hooks/useAbonosFactura";
import { leerAbonosFactura } from "../../services/abonosFactura";

const h = vi.hoisted(() => ({
  from: vi.fn(), piloto: vi.fn(), cuenta: vi.fn(), revisar: vi.fn(),
  sesion: { organizationId: "org", role: "contador", userId: "uid", generation: 1, assertCurrent: vi.fn() },
}));
vi.mock("@/hooks/shared/useOrgFilter", () => ({ useOrgFilter: () => ({ orgListo: true, organizationId: "org" }) }));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ role: "contador" }) }));
vi.mock("@/lib/auth/authOperationScope", () => ({ captureAuthDataScope: () => h.sesion }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: h.from } }));
vi.mock("@/services/conciliacion2027", () => ({ consultarPiloto: h.piloto }));
vi.mock("../../hooks/useTesoreriaCuentas", () => ({ useCuentasBancarias: h.cuenta }));
vi.mock("../../hooks/useVinculosPdfPorMovimiento", () => ({ useVinculosPdfPorMovimiento: h.revisar }));
vi.mock("../DetallePagoSheet", () => ({ DetallePagoSheet: () => null }));

const cuenta = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const linea = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const banco = { id: cuenta, organization_id: "org", alias: "Banco 1", moneda: "USD", activa: true, fecha_saldo_inicial: "2026-08-01" };
const ref = { id: "pago1", fecha: "2026-08-13", monto: 41820, cuenta, moneda: "USD" };
const fila = { id: "mov1", cuenta_bancaria_id: cuenta, pago_factura_id: ref.id, fecha: ref.fecha,
  abono: ref.monto, cargo: 0, estado_conciliacion: "Conciliado" };
const base = "/tesoreria/conciliacion?cuenta=" + cuenta + "&mes=2026-08";
const href = base + "&linea=" + linea;

function datos(filas: typeof fila[], count = filas.length) {
  const builder = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
    then: (resolve: (v: unknown) => void) => resolve({ data: filas, count, error: null }),
  };
  h.from.mockReturnValue(builder);
  return builder;
}

function montar(referencias = [ref]) {
  const client = new QueryClient();
  render(<MemoryRouter><QueryClientProvider client={client}>
    {referencias.map(p => <CobroEnTesoreria key={p.id} org="org" folio="F956" cuenta={cuenta} pago={p.id} referencias={referencias} />)}
  </QueryClientProvider></MemoryRouter>);
  return client;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.sesion.organizationId = "org";
  h.cuenta.mockReturnValue({ isSuccess: true, data: [banco] });
  h.piloto.mockResolvedValue(true);
  h.revisar.mockReturnValue({ data: new Map() });
});

it("lee la factura en un lote y deja la decisión de línea abierta para el abono sin PDF", async () => {
  const builder = datos([fila, { ...fila, id: "mov2", pago_factura_id: "pago2" }]);
  h.revisar.mockReturnValue({ data: new Map([["mov2", { estado: "vinculado", href }]]) });
  montar([ref, { ...ref, id: "pago2" }]);
  expect(await screen.findByText("Abono por vincular")).toBeVisible();
  expect(screen.getByText("Abono vinculado al PDF")).toBeVisible();
  const links = screen.getAllByRole("link", { name: "Revisar abono" });
  expect(links.map(a => a.getAttribute("href"))).toEqual([base, href]);
  expect(h.piloto).toHaveBeenCalledOnce();
  expect(h.from).toHaveBeenCalledExactlyOnceWith("bbva_movimientos");
  expect(builder.eq).toHaveBeenCalledWith("organization_id", "org");
  expect(builder.in).toHaveBeenCalledWith("pago_factura_id", ["pago1", "pago2"]);
  expect(builder.in).toHaveBeenCalledWith("cuenta_bancaria_id", [cuenta]);
  expect(builder.is).toHaveBeenCalledWith("deleted_at", null);
  expect(builder.is).toHaveBeenCalledWith("pago_factura_lote_id", null);
});

it("coteja cuenta y mes del vínculo, y distingue el parcial", () => {
  expect(enlaceAbono(ref, { estado: "parcial", href })).toEqual({ texto: "Abono vinculado en parte", href });
  expect(enlaceAbono(ref, { estado: "vinculado", href: "https://externo.invalid" + href + "&extra=otro" })?.href).toBe(href);
  expect(enlaceAbono(ref, { estado: "vinculado", href: href.replace("2026-08", "2026-10") })).toBeUndefined();
  expect(enlaceAbono(ref, { estado: "vinculado", href: href.replace(cuenta, linea) })).toBeUndefined();
  expect(enlaceAbono({ ...ref, fecha: "2026-09-31" })).toBeUndefined();
});

it("regresa exactamente al pago de la misma factura sin transportar el expediente", async () => {
  function Origen() {
    const ubicacion = useLocation();
    return <output>{JSON.stringify(ubicacion.state)}</output>;
  }
  const factura = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const pago = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  datos([{ ...fila, pago_factura_id: pago }]);
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <CobroEnTesoreria org="org" folio="F956" cuenta={cuenta} pago={pago} factura={factura} referencias={[{ ...ref, id: pago }]} />
    <Origen />
  </QueryClientProvider></MemoryRouter>);
  fireEvent.click(await screen.findByRole("link", { name: "Revisar abono" }));
  expect(screen.getByRole("status")).toHaveTextContent(JSON.stringify({ from: "/facturacion/" + factura + "?tab=cobros#cobro-" + pago }));
});

it.each([
  [], [fila, fila], [{ ...fila, cargo: 1 }], [{ ...fila, abono: 1 }],
  [{ ...fila, fecha: "2026-08-14" }], [{ ...fila, cuenta_bancaria_id: linea }], [{ ...fila, estado_conciliacion: "Ignorado" }],
].map(filas => ({ filas })))("no propone una línea con movimiento ambiguo o distinto %#", async ({ filas }) => {
  datos(filas);
  const client = montar();
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(screen.getByText("Abono por verificar")).toBeVisible();
  expect(screen.queryByRole("link")).toBeNull();
});

it("respeta el inicio de la cuenta y evita consultar antes de la apertura", () => {
  h.cuenta.mockReturnValue({ isSuccess: true, data: [{ ...banco, fecha_saldo_inicial: "2026-08-25" }] });
  montar();
  expect(screen.getByText(/Anterior a la apertura/)).toBeVisible();
  expect(h.piloto).not.toHaveBeenCalled();
  expect(screen.queryByRole("link")).toBeNull();
});

it("fuera del piloto no muestra estado bancario", async () => {
  h.piloto.mockResolvedValue(false);
  montar();
  await waitFor(() => expect(screen.queryByText("Abono por verificar")).toBeNull());
  expect(h.from).not.toHaveBeenCalled();
});

it("descarta una sesión ajena antes de consultar", () => {
  h.sesion.organizationId = "otra";
  montar();
  expect(h.piloto).not.toHaveBeenCalled();
  expect(screen.queryByRole("link")).toBeNull();
});

it("rechaza datos truncados en vez de elegir el primer abono", async () => {
  datos([fila], 2);
  await expect(leerAbonosFactura("org", [ref], h.sesion.assertCurrent)).rejects.toThrow(/abono completo/);
});
