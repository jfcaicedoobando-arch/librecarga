import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { MemoryRouter } from "react-router";
import { queryClient } from "@/lib/query/queryClient";
import { opcionesListadoCotizaciones } from "../../hooks/consultaListadoCotizaciones";
import Cotizaciones from "../Cotizaciones";

const m = vi.hoisted(() => ({
  listar: vi.fn(), indicadores: vi.fn(), captura: vi.fn(), aviso: vi.fn(),
  org: { organizationId: "org" as string | null, orgListo: true },
}));
vi.mock("@/lib/observability/sentry/runtime", () => ({ loadInitializedSentry: async () => ({ captureException: m.captura }) }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifyError: m.aviso }));
vi.mock("@/hooks/shared/useOrgFilter", () => ({ useOrgFilter: () => m.org }));
vi.mock("@/lib/contexts/AuthContext", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ canWriteCotizaciones: false }) }));
vi.mock("@/hooks/shared", async () => ({
  usePermissions: () => ({}), ...await import("@/hooks/shared/useCargaExpirada"),
}));
vi.mock("@/features/catalogos/hooks/useTcInicial", () => ({ useTcInicial: () => ({}) }));
vi.mock("@/features/cliente/hooks/useClientes", () => ({ useClientesForSelect: () => ({ data: [] }) }));
vi.mock("../../hooks", () => import("../../hooks/useCotizacionesPageController"));
vi.mock("../../hooks/useCotizacionActions", () => ({ useCotizacionActions: () => ({}) }));
vi.mock("../../hooks/useCotizacionVersiones", () => ({ useDuplicarCotizacion: () => ({}) }));
vi.mock("../../services/paginados", () => ({
  SORT_KEY_TO_COLUMN: { fecha: "created_at" }, fetchCotizacionesPaginadas: m.listar,
}));
vi.mock("../../services/agregados", () => ({ fetchCotizacionAgregados: m.indicadores }));
vi.mock("../../components/cotizacionesColumns", () => ({ buildCotizacionesColumns: () => [] }));
vi.mock("../../components/CotizacionesFiltersBar", () => ({ CotizacionesFiltersBar: () => null }));
vi.mock("../../components/CotizacionesFilterSelects", () => ({ SegmentoTabs: () => null }));
vi.mock("../../components/CotizacionesPageActions", () => ({ CotizacionesPageActions: () => null }));
vi.mock("../../components/CotizacionMobileCard", () => ({ CotizacionMobileCard: () => null }));
vi.mock("@/components/shared/Seo", () => ({ Seo: () => null }));
vi.mock("@/components/shared/dataTable/ResponsiveDataTable", () => ({
  ResponsiveDataTable: ({ data }: { data: { folio: string }[] }) => <p>{data[0]?.folio}</p>,
}));

const cancelacion = { code: "57014", status: 500, message: "canceling statement due to statement timeout" };
const respuesta = { rows: [{ id: "c1", folio: "COT-1" }], count: 1 };
function Vista() {
  return <MemoryRouter><QueryClientProvider client={queryClient}>
    <NuqsTestingAdapter searchParams="?estado=Enviada&cliente=c1"><Cotizaciones /></NuqsTestingAdapter>
  </QueryClientProvider></MemoryRouter>;
}

beforeEach(() => {
  m.org = { organizationId: "org", orgListo: true };
  m.listar.mockReset().mockResolvedValue(respuesta);
  m.indicadores.mockReset().mockResolvedValue(null);
  queryClient.setQueryDefaults(["cotizaciones"], { retryDelay: 0 });
});
afterEach(() => { cleanup(); queryClient.clear(); vi.clearAllMocks(); });

it.each([{ ...cancelacion }, new Error("Falló la consulta", { cause: { ...cancelacion } })])(
  "57014 corta los reintentos automáticos y permite recuperar la misma página manualmente", async error => {
    m.listar.mockRejectedValueOnce(error);
    render(<Vista />);
    expect(await screen.findByRole("alert")).toHaveTextContent("La consulta se canceló");
    expect(screen.queryByText(/0 cotizaciones encontradas/)).not.toBeInTheDocument();
    expect(m.listar).toHaveBeenCalledTimes(1);
    expect(m.captura).toHaveBeenCalledTimes(1);
    expect(m.captura).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({
      tags: expect.objectContaining({ pg_code: "57014", query_root: "cotizaciones" }),
    }));
    expect(m.aviso).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText("COT-1")).toBeVisible();
    expect(screen.getByText("1 cotización encontrada")).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(m.listar).toHaveBeenCalledTimes(2);
    expect(m.listar.mock.calls[1]).toEqual(m.listar.mock.calls[0]);
    expect(m.listar).toHaveBeenLastCalledWith(expect.objectContaining({ filterEstado: "Enviada", filterCliente: "c1" }));
    expect(m.indicadores).toHaveBeenCalledTimes(1);
  },
);

it("respeta los dos reintentos de un 503 y deja los indicadores independientes", async () => {
  m.listar.mockRejectedValueOnce({ status: 503 }).mockRejectedValueOnce({ status: 503 });
  m.indicadores.mockRejectedValueOnce(cancelacion);
  render(<Vista />);
  expect(await screen.findByText("COT-1")).toBeVisible();
  expect(m.listar).toHaveBeenCalledTimes(3);
  await waitFor(() => expect(m.indicadores).toHaveBeenCalledTimes(2));
  expect(m.captura).not.toHaveBeenCalled();
});

it("un fallo de permisos no se reintenta ni se presenta como cancelación", async () => {
  m.listar.mockRejectedValueOnce({ code: "42501" });
  render(<Vista />);
  expect(await screen.findByRole("alert")).not.toHaveTextContent("La consulta se canceló");
  expect(m.listar).toHaveBeenCalledTimes(1);
});

it.each(["org", null])("espera la organización resuelta (%s) antes de pedir la tabla y los indicadores", async (id) => {
  m.org = { organizationId: null, orgListo: false };
  const { rerender } = render(<Vista />);
  expect(m.listar).not.toHaveBeenCalled();
  expect(m.indicadores).not.toHaveBeenCalled();
  m.org = { organizationId: id, orgListo: true };
  rerender(<Vista />);
  expect(await screen.findByText("COT-1")).toBeVisible();
  expect(m.listar).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ organizationId: id }));
  expect(m.indicadores).toHaveBeenCalledTimes(1);
});

it("conserva las políticas configuradas para una clave sin convertirlas en intentos adicionales", () => {
  const cache = new QueryClient();
  const clave = ["cotizaciones", "paginadas"];
  const error = new Error("Transitorio");
  cache.setQueryDefaults(clave, { retry: 1 });
  expect(opcionesListadoCotizaciones(cache, clave).retry(0, error)).toBe(true);
  expect(opcionesListadoCotizaciones(cache, clave).retry(1, error)).toBe(false);
  cache.setQueryDefaults(clave, { retry: false });
  expect(opcionesListadoCotizaciones(cache, clave).retry(0, error)).toBe(false);
});
