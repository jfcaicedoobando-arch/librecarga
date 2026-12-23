import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppRole } from "@/types/appRole";
import type { SolicitudPricingRow } from "@/features/crm/services/pricing/tiposPricing";
import type { TarifaRespuestaRow } from "@/features/crm/services/pricing/tarifasRespuesta";
import { SolicitudPricingDetalle } from "../SolicitudPricingDetalle";

const m = vi.hoisted(() => ({
  navigate: vi.fn(), accion: vi.fn(), elegir: vi.fn(),
  role: "admin" as AppRole | null, userId: "usuario", tarifas: [] as TarifaRespuestaRow[],
}));
vi.mock("react-router", async (o) => ({ ...(await o<typeof import("react-router")>()), useNavigate: () => m.navigate }));
vi.mock("@/lib/contexts/AuthContext", () => ({ useAuth: () => ({ role: m.role, effectiveRole: m.role, user: { id: m.userId } }) }));
vi.mock("@/features/crm/hooks/usePricingCrm", () => ({
  useOpcionesPricing: () => ({ data: [] }),
  useAccionSolicitud: () => ({ isPending: false, mutate: m.accion }),
  useGuardarSolicitud: () => ({ isPending: false, mutate: vi.fn() }),
}));
vi.mock("@/features/crm/hooks/useTarifasRespuestaPricing", () => ({
  useTarifasRespuestaPricing: () => ({ data: m.tarifas, isLoading: false, isError: false, refetch: vi.fn() }),
}));
vi.mock("@/features/crm/hooks/useOpcionesTarifario", () => ({
  useOpcionesTarifario: () => ({ opciones: m.tarifas, elegida: null, esFob: false,
    cargosFob: [], cargosLocales: [], isLoading: false, busy: null, elegir: m.elegir }),
}));
vi.mock("@/features/costeo", () => ({ TarifaForm: () => null }));
vi.mock("../AdjuntosSolicitudPricing", () => ({ AdjuntosSolicitudPricing: () => null }));
vi.mock("../ResumenSolicitudPricing", () => ({ ResumenSolicitudPricing: () => null }));
vi.mock("../OpcionPricingEditor", () => ({ OpcionPricingEditor: () => null }));
vi.mock("../RelojPricing", () => ({ RelojPricing: () => null }));
vi.mock("../fase6/VersionesPricing", () => ({ VersionesPricing: () => null }));
vi.mock("../fase6/CostoVsRealPricing", () => ({ CostoVsRealPricing: () => null }));
vi.mock("../fase6/RecotizarPricing", () => ({ RecotizarPricing: () => null }));
vi.mock("../fase6/PerdidaPricing", () => ({ PerdidaPricing: () => null }));
vi.mock("../AccionesFlujoPricing", () => ({ AccionesFlujoPricing: () => null }));
vi.mock("../AjustePlazoPricing", () => ({ AjustePlazoPricing: () => null }));

const etapa = { organization_id: "org", tipo: "abierta", activa: true, deleted_at: null } as const;
const oportunidad = { id: "op", organization_id: "org", deleted_at: null, etapa };
const solicitud: SolicitudPricingRow = {
  oportunidad,
  id: "sol", organization_id: "org", oportunidad_id: "op", solicitante_id: "solicitante", created_by: "creador",
  version: 1, recotizada_at: null, motivo_perdida_id: null, perdida_at: null, perdida_nota: null, perdida_por: null, estado: "respondida", folio: "SOL-1", fecha: "2026-10-10", complejidad: "baja", created_at: "", updated_at: "",
  cantidad: 1, cliente: null, commodity: null, container_size: null, deleted_at: null, delivery: null,
  destino: "Manzanillo", dimensiones: null, enviada_at: null, estibable: null, fecha_tentativa_carga: null,
  imo: null, incoterm: "FAS", notas: null, origen: "Ningbo", peso: null, pod: null, pol: null,
  respondida_at: null, submodalidad: null, volumen_cbm: null, imo_clase: null, imo_un: null, modalidad_negocio: null, baterias_litio: null, known_shipper: null, tipo_aeronave: null, origen_cp: null, destino_cp: null, paradas: null, cruce_fronterizo: null, in_bond: null, tipo_unidad: null, tarimas: null, arrastre_puerto: null, retorno_vacio: null, sobrepeso: null, asignada_a: null, pausada_at: null, info_motivo: null, motivo_sin_opcion: null, aviso_80_at: null, aviso_vencida_at: null, servicio: "Marítimo", tipo_carga: "40' High Cube", unidad_medida: null, tipo_operacion: null, sector_economico: null, tipo_solicitud: null, complejidad_motivo: null, plazo_motivo: null,
  vence_at: null, tarifa_tarifario_id: null,
};
const tarifa: TarifaRespuestaRow = {
  id: "tarifa-respuesta", flete_base: 1.23, moneda: "USD", unidad_flete: null, carta_garantia: null,
  transit_time_dias: null, vigente_hasta: "2099-11-08", notas: "Sujeto a espacio en buque", agente: { nombre: "Agente" },
  naviera: { name: "APL" }, tipo: { code: "40HC" }, ruta: { origen: { name: "Ningbo" }, destino: { name: "Manzanillo" } },
};
const botonCotizar = () => screen.queryByRole("button", { name: "Cotizar con esta opción" });
beforeEach(() => { vi.clearAllMocks(); m.role = "admin"; m.userId = "usuario"; m.tarifas = [tarifa]; });
afterEach(cleanup);

describe("cotizar la respuesta desde el detalle compartido de CRM y bandeja", () => {
  it.each([
    { servicio: "Marítimo", tipo: "ganada" }, { servicio: "Aéreo", tipo: "perdida" },
    { servicio: "Terrestre", tipo: "ganada" }, { servicio: "Almacenaje", tipo: "perdida" },
  ] as const)("conserva la respuesta de $servicio pero no permite cotizar una oportunidad $tipo", ({ servicio, tipo }) => {
    const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
    render(<QueryClientProvider client={client}><SolicitudPricingDetalle solicitud={{
      ...solicitud, servicio, oportunidad: { ...oportunidad, etapa: { ...etapa, tipo } },
    }} /></QueryClientProvider>);
    expect(screen.getByText("Opción 1")).toBeInTheDocument();
    expect(screen.getByText(/etapa abierta y activa/)).toBeVisible();
    expect(screen.queryByRole("button", { name: /Cotizar con esta/ })).not.toBeInTheDocument();
    expect(m.navigate).not.toHaveBeenCalled();
    client.clear();
  });
  it("si deja de verse la oportunidad, tampoco ofrece cotizar transporte con almacenaje", () => {
    render(<SolicitudPricingDetalle solicitud={{ ...solicitud, incluye_almacenaje: true, oportunidad: null }} />);
    expect(screen.queryByRole("button", { name: /Cotizar transporte|Elegir transporte/ })).not.toBeInTheDocument();
    expect(screen.getByText(/etapa abierta y activa/)).toBeVisible();
  });
  it.each(["Marítimo", "Aéreo", "Terrestre"])("no permite volver a cotizar una solicitud Cotizada de %s", (servicio) => {
    const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
    render(<QueryClientProvider client={client}><SolicitudPricingDetalle solicitud={{ ...solicitud, servicio, estado: "cotizada" }} /></QueryClientProvider>);
    expect(screen.queryByRole("button", { name: /Cotizar con esta/ })).not.toBeInTheDocument();
    expect(m.navigate).not.toHaveBeenCalled();
    client.clear();
  });
  it("mantiene una acción al pasar de Enviada a Respondida sin opción de tarifario elegida", () => {
    const { rerender } = render(<SolicitudPricingDetalle solicitud={{ ...solicitud, estado: "enviada" }} />);
    expect(screen.getByRole("button", { name: "Usar esta opción" })).toBeInTheDocument();
    expect(botonCotizar()).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Marcar respondida" }));
    expect(m.accion).toHaveBeenCalledWith({ id: "sol", oportunidadId: "op", accion: "responder" });
    rerender(<SolicitudPricingDetalle solicitud={solicitud} />);
    expect(screen.queryByRole("button", { name: "Usar esta opción" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cotizar con esta opción" }));
    expect(m.navigate).toHaveBeenCalledExactlyOnceWith("/cotizaciones/nueva?tarifa=tarifa-respuesta&solicitud=sol&oportunidad=op");
    expect(m.elegir).not.toHaveBeenCalled();
    expect(m.accion).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Agregar tarifa" })).toBeInTheDocument();
  });
  it.each(["admin", "admin_org", "super_admin", "ejecutivo_pricing", "gerente_operaciones"] as const)("permite cotizar al rol Pricing %s sin ser creador", (role) => {
    m.role = role;
    render(<SolicitudPricingDetalle solicitud={solicitud} />);
    expect(botonCotizar()).toBeInTheDocument();
  });
  it.each(["creador", "solicitante"])("permite al vendedor %s y conserva la tarifa elegida de entre varias", (userId) => {
    m.role = "vendedor"; m.userId = userId; m.tarifas = [tarifa, { ...tarifa, id: "otra-respuesta" }];
    render(<SolicitudPricingDetalle solicitud={solicitud} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Cotizar con esta opción" })[1]);
    expect(m.navigate).toHaveBeenCalledExactlyOnceWith("/cotizaciones/nueva?tarifa=otra-respuesta&solicitud=sol&oportunidad=op");
    expect(m.elegir).not.toHaveBeenCalled(); expect(m.accion).not.toHaveBeenCalled();
  });
  it("no amplía el acceso a un vendedor ajeno a la solicitud", () => {
    m.role = "vendedor";
    render(<SolicitudPricingDetalle solicitud={solicitud} />);
    expect(botonCotizar()).not.toBeInTheDocument();
  });
  it.each(["contador", "tesorero", "gerente_visor", null] as const)("no permite cotizar al creador sin escritura (%s)", (role) => {
    m.role = role; m.userId = "creador";
    render(<SolicitudPricingDetalle solicitud={solicitud} />);
    expect(botonCotizar()).not.toBeInTheDocument();
    expect(screen.getByText("Opción 1")).toBeInTheDocument();
  });
  it("no cotiza una solicitud cancelada", () => {
    render(<SolicitudPricingDetalle solicitud={{ ...solicitud, estado: "cancelada" }} />);
    expect(botonCotizar()).not.toBeInTheDocument();
  });
  it("omite oportunidad vacía sin inventar un vínculo", () => {
    render(<SolicitudPricingDetalle solicitud={{ ...solicitud, oportunidad_id: "" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Cotizar con esta opción" }));
    expect(m.navigate).toHaveBeenCalledExactlyOnceWith("/cotizaciones/nueva?tarifa=tarifa-respuesta&solicitud=sol");
  });
});
