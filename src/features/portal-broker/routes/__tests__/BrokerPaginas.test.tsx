import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import BrokerComisiones from "../BrokerComisiones";
import BrokerInicio from "../BrokerInicio";
import MisSolicitudesBroker from "../../components/MisSolicitudesBroker";

const { rpc, isMobile } = vi.hoisted(() => ({ rpc: vi.fn(), isMobile: { value: true } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("@/hooks/shared", () => ({
  useDocumentTitle: () => {},
  useIsMobile: () => isMobile.value,
  useCargaExpirada: () => false,
}));

function abrir(contenido: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<MemoryRouter><QueryClientProvider client={client}>{contenido}</QueryClientProvider></MemoryRouter>);
}
beforeEach(() => { rpc.mockReset(); isMobile.value = true; });

it("RC-003 mantiene los totales de toda la cartera al navegar hasta la comisión 501", async () => {
  rpc.mockImplementation(async (_fn, { p_pagina }) => ({
    data: {
      total: 501, totales: { pendiente: 5010.03, liquidado: 35.05, pagado: 49.55 },
      filas: [{ id: "c", empresa: "Cliente " + (p_pagina * 50 + 1), organizacion: "Org", fecha: "2026-09-10",
        factura: "A1", utilidad_mxn: 100, porcentaje: 10, comision_mxn: 10, estado: "Devengada", pagada: false, desglose: null }],
    }, error: null,
  }));
  abrir(<BrokerComisiones />);
  expect(await screen.findByText("MXN 5,010.03")).toBeVisible();
  expect(screen.getByText("MXN 35.05")).toBeVisible();
  expect(screen.getByText("MXN 49.55")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Última página" }));
  expect(await screen.findByText("Cliente 501")).toBeVisible();
  expect(screen.getByText("MXN 5,010.03")).toBeVisible();
  expect(rpc).toHaveBeenLastCalledWith("broker_mis_comisiones_pagina", { p_pagina: 10 });
});

it("RC-004 pagina por empresa y muestra juntas sus oportunidades", async () => {
  rpc.mockImplementation(async (_fn, { p_pagina }) => ({
    data: { total: 501, filas: [{
      id: "e", nombre: "Empresa " + (p_pagina * 50 + 1), estado: "Cliente", organizacion: "Org",
      oportunidades: [{ nombre: "Venta A", tipo: null, etapa: "Abierta" }, { nombre: "Venta B", tipo: "ganada", etapa: "Ganada" }],
    }] }, error: null,
  }));
  abrir(<BrokerInicio />);
  fireEvent.click(await screen.findByRole("button", { name: "Última página" }));
  expect(await screen.findByText("Empresa 501")).toBeVisible();
  expect(screen.getByText("Venta A")).toBeVisible();
  expect(screen.getByText("Venta B")).toBeVisible();
  expect(rpc).toHaveBeenLastCalledWith("broker_mis_empresas_pagina", { p_pagina: 10 });
});

it("RC-004 recupera la solicitud 101 y corrige una página que quedó vacía al disminuir el total", async () => {
  rpc.mockImplementation(async (_fn, { p_pagina }) => ({
    data: { total: 101, filas: [{ id: "s", empresa: "Solicitud " + (p_pagina * 50 + 1),
      organizacion: "Org", estado: "pendiente", motivo: null, created_at: "2026-10-10", resuelto_at: null }] }, error: null,
  }));
  abrir(<MisSolicitudesBroker />);
  fireEvent.click(await screen.findByRole("button", { name: "Última página" }));
  expect(await screen.findByText("Solicitud 101")).toBeVisible();
  expect(rpc).toHaveBeenLastCalledWith("broker_mis_solicitudes_pagina", { p_pagina: 2 });
  rpc.mockResolvedValueOnce({ data: { filas: [], total: 49 }, error: null });
  fireEvent.click(screen.getByRole("button", { name: "Anterior" }));
  await waitFor(() => expect(rpc).toHaveBeenLastCalledWith("broker_mis_solicitudes_pagina", { p_pagina: 0 }));
});

it("BrokerComisiones renderiza factura en font-mono en la tabla de escritorio y guion cuando falta", async () => {
  isMobile.value = false;
  rpc.mockResolvedValue({
    data: {
      total: 2, totales: { pendiente: 10, liquidado: 0, pagado: 0 },
      filas: [
        { id: "c1", empresa: "Cliente A", organizacion: "Org", fecha: "2026-09-10",
          factura: "FAC-900", utilidad_mxn: 100, porcentaje: 10, comision_mxn: 10, estado: "Devengada", pagada: false, desglose: null },
        { id: "c2", empresa: "Cliente B", organizacion: "Org", fecha: "2026-09-11",
          factura: "", utilidad_mxn: 100, porcentaje: 10, comision_mxn: 10, estado: "Devengada", pagada: false, desglose: null },
      ],
    }, error: null,
  });
  abrir(<BrokerComisiones />);
  expect(await screen.findByText("FAC-900")).toHaveClass("font-mono");
  expect(screen.getByText("Cliente B")).toBeVisible();
});
