import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { terminoRep } from "../../../domain/busquedaRep";
import { buscarSustituto } from "../../../services/buscarSustituto";
import { ResultadosSustituto } from "../ResultadosSustituto";

const { invocar, permisos, vigente, descargar } = vi.hoisted(() => ({
  invocar: vi.fn(), permisos: vi.fn(), vigente: vi.fn(), descargar: vi.fn(),
}));
vi.mock("../../../services/descargarCfdiFacturapi", () => ({ descargarCfdiFacturapi: descargar }));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: permisos }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: invocar } } }));
vi.mock("@/lib/auth/authOperationScope", () => ({ captureAuthOperationScope: () => ({ assertCurrent: vigente, isCurrent: () => true }) }));

const org = "00000000-0000-4000-8000-000000000010";
const caso = {
  factura_id: "00000000-0000-4000-8000-000000000011", pago_id: "00000000-0000-4000-8000-000000000012",
  factura_numero: "F100", folio: "P187", fase: "cancelando",
  original: "00000000-0000-4000-8000-0000000000AA", sustituto: "00000000-0000-4000-8000-0000000000BB",
};
const respuesta = { organization_id: org, termino: "P187", coincidencias: [caso] };
const panel = (termino = "P187") => <QueryClientProvider client={new QueryClient()}>
  <ResultadosSustituto org={org} termino={termino} vacio={<p>Sin resultados</p>} />
</QueryClientProvider>;

beforeEach(() => {
  vi.resetAllMocks();
  permisos.mockReturnValue({ canEmitirFactura: true });
});

it("admite UUID o folio exacto y descarta fragmentos, patrones y números fuera de rango", () => {
  expect(terminoRep(" p-187 ")).toBe("P187");
  expect(terminoRep(caso.sustituto.toLowerCase())).toBe(caso.sustituto);
  for (const texto of ["187", "P1%", "P0", "P2147483648", "UUID", "P-1,otra.eq.1"]) expect(terminoRep(texto)).toBeNull();
});

it("ofrece ambos REP del mismo cobro sin timbrar ni cancelar", async () => {
  invocar.mockResolvedValue({ data: respuesta });
  render(panel());
  expect(screen.getByText(/Buscando el REP/)).toBeInTheDocument();
  expect(await screen.findByText(/Cancelación del original en trámite/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Ver cobro de F100/ }))
    .toHaveAttribute("href", `/facturacion/${caso.factura_id}?tab=cobros#cobro-${caso.pago_id}`);
  expect(descargar).not.toHaveBeenCalled();
  expect(screen.getAllByRole("button")).toHaveLength(4);
  expect(screen.getByText(caso.original)).toBeVisible();
  expect(screen.getByText(caso.sustituto)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Descargar XML del REP sustituto P187" }));
  fireEvent.click(screen.getByRole("button", { name: "Descargar PDF del REP original" }));
  expect(descargar.mock.calls).toEqual([
    [{ tipo: "xml", pagoId: caso.pago_id, uuidRep: caso.sustituto }],
    [{ tipo: "pdf", pagoId: caso.pago_id, uuidRep: caso.original }],
  ]);
  expect(invocar).toHaveBeenCalledExactlyOnceWith("facturapi-cancelar-rep", {
    body: { sustitucion: "buscar_sustituto", organization_id: org, termino: "P187" },
  });
  expect(vigente).toHaveBeenCalledOnce();
});

it("respeta el rol fiscal y no confunde un error de consulta con una búsqueda vacía", async () => {
  permisos.mockReturnValue({ canEmitirFactura: false, role: "operador" });
  const { rerender } = render(panel());
  expect(screen.getByText("Sin resultados")).toBeInTheDocument();
  expect(invocar).not.toHaveBeenCalled();
  permisos.mockReturnValue({ canEmitirFactura: false, role: "ejecutivo_cobranza" });
  invocar.mockResolvedValueOnce({ error: new Error("red") })
    .mockResolvedValueOnce({ data: { ...respuesta, coincidencias: [] } });
  rerender(panel());
  fireEvent.click(await screen.findByRole("button", { name: "Reintentar" }));
  expect(await screen.findByText("Sin resultados")).toBeInTheDocument();
});

it("descarta respuestas ajenas, ambiguas o incongruentes y un cambio de sesión", async () => {
  for (const cambio of [{ organization_id: caso.pago_id }, { termino: "P2" },
    { coincidencias: [{ ...caso, original: caso.sustituto }] }, { coincidencias: [{ ...caso, folio: "P1" }] },
    { coincidencias: Array(6).fill(caso) }]) {
    invocar.mockResolvedValueOnce({ data: { ...respuesta, ...cambio } });
    await expect(buscarSustituto(org, "P187")).rejects.toThrow(/verificar/);
  }
  vigente.mockImplementationOnce(() => { throw new Error("Cambió la sesión"); });
  invocar.mockResolvedValueOnce({ data: respuesta });
  await expect(buscarSustituto(org, "P187")).rejects.toThrow(/sesión/);
});

it("al cambiar de búsqueda no queda un vínculo anterior y se informa el rechazo", async () => {
  invocar.mockResolvedValueOnce({ data: { ...respuesta, termino: caso.sustituto, coincidencias: [{ ...caso, fase: "rechazada" }] } });
  const { rerender } = render(panel(caso.sustituto));
  expect(await screen.findByText(/Cancelación rechazada/)).toBeInTheDocument();
  invocar.mockResolvedValueOnce({ data: { ...respuesta, termino: "P2", coincidencias: [] } });
  rerender(panel("P2"));
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.queryByRole("button", { name: /Descargar/ })).toBeNull();
  await waitFor(() => expect(screen.getByText("Sin resultados")).toBeInTheDocument());
});
