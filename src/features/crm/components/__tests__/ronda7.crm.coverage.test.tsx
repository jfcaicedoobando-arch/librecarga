import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OpcionPricingRow } from "@/features/crm/services/pricing/tiposPricing";
import type { ReglaScoring } from "@/features/crm/services/scoring/reglasScoringCrm";
import type { DatosSolicitud } from "../pricing/SolicitudPricingCampos";

const hooks = vi.hoisted(() => ({
  eliminarOpcion: vi.fn(),
  guardarOpcion: vi.fn(),
  eliminarRegla: vi.fn(),
  actualizarRegla: vi.fn(),
  crearContacto: vi.fn(),
  guardarSolicitud: vi.fn(),
}));

vi.mock("@/features/crm/hooks/usePricingCrm", () => ({
  useEliminarOpcion: () => ({ mutate: hooks.eliminarOpcion, isPending: false }),
  useGuardarOpcion: () => ({ mutate: hooks.guardarOpcion, isPending: false }),
  useTarifasPricing: () => ({ data: [], isError: false, isFetching: false, refetch: vi.fn() }),
  useUsuariosOrgCrm: () => ({ data: [] }),
  useGuardarSolicitud: () => ({ mutateAsync: hooks.guardarSolicitud, isPending: false }),
  ErrorEnvioSolicitudPricing: class ErrorEnvioSolicitudPricing extends Error {},
}));
vi.mock("@/features/crm/hooks/useScoringCrm", () => ({
  useEliminarRegla: () => ({ mutate: hooks.eliminarRegla, isPending: false }),
  useActualizarRegla: () => ({ mutate: hooks.actualizarRegla, isPending: false }),
}));
vi.mock("@/features/crm/hooks/useObjetosCrm", () => ({
  useCrearContactoCrm: () => ({ mutateAsync: hooks.crearContacto, isPending: false }),
}));
vi.mock("@/features/crm/hooks/usePropiedadesCrm", () => ({
  usePropiedadesCrm: () => ({ data: [], isPending: false, isError: false, isFetching: false, refetch: vi.fn() }),
}));
vi.mock("@/features/crm/components/nuevaOportunidad/OportunidadEmpresaField", () => ({
  OportunidadEmpresaField: () => <div data-testid="empresa-field" />,
}));
vi.mock("@/features/catalogos", () => ({
  NavieraSelect: () => <div data-testid="naviera-select" />,
  PortIdSelect: () => <div data-testid="port-select" />,
}));
vi.mock("@/features/catalogos/hooks", () => ({
  usePuertos: () => ({ data: [] }),
  useTiposContenedor: () => ({ data: [] }),
}));
vi.mock("@/features/crm/components/pricing/CargosPricingCampos", () => ({
  CargosPricingCampos: () => <div data-testid="cargos-field" />,
}));
vi.mock("@/features/crm/components/pricing/AdjuntosSolicitudPricing", () => ({
  AdjuntosSolicitudPricing: () => null,
}));
vi.mock("@/features/crm/components/pricing/AdjuntosPendientes", () => ({
  AdjuntosPendientes: () => null,
}));
vi.mock("@/lib/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u-1" } }),
}));
vi.mock("@/hooks/shared/useOrgActiva", () => ({
  useOrgActiva: () => ({ organizationId: "org-1" }),
}));

import { OpcionPricingEditor } from "../pricing/OpcionPricingEditor";
import { ReglaScoringEliminar } from "../scoring/ReglaScoringControles";
import { CamposAlmacenaje } from "../pricing/CamposAlmacenaje";
import { SolicitudPricingGenerales } from "../pricing/SolicitudPricingGenerales";
import { SolicitudPricingRuta } from "../pricing/SolicitudPricingRuta";
import { SolicitudPricingDialog } from "../pricing/SolicitudPricingDialog";
import { NuevoContactoDialog } from "../objetos/NuevoContactoDialog";

beforeEach(() => {
  vi.clearAllMocks();
});

const opcion: OpcionPricingRow = {
  agente: null, naviera_id: null, carta_garantia: null, transito: null, ruta: null, tarifa_id: null,
  of_tarifa: null, of_moneda: "USD", of_unidad: null,
  origen_tarifa: null, origen_moneda: "USD", origen_unidad: null,
  recoleccion_tarifa: null, recoleccion_moneda: "MXN", recoleccion_unidad: null,
  otros_concepto: null, otros_tarifa: null, otros_moneda: "USD", otros_unidad: null,
  id: "op-1",
  organization_id: "org-1",
  solicitud_id: "sol-1",
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
  created_by: "u-1",
  orden: 1,
};

const regla: ReglaScoring = {
  id: "reg-1",
  objeto: "oportunidad",
  criterio: "Industria objetivo",
  fuente: "propiedad",
  propiedad_id: null,
  opcion_id: null,
  valor_texto: null,
  min: null,
  max: null,
  puntos: 10,
  activa: true,
  orden: 1,
};

describe("Ronda 7 — CRM cobertura UI", () => {
  it("OpcionPricingEditor confirma Quitar opción y cierra al cancelar o eliminar", async () => {
    render(<OpcionPricingEditor solicitudId="sol-1" organizationId="org-1" orden={1} opcion={opcion} editable />);
    fireEvent.click(screen.getByRole("button", { name: "Quitar opción" }));
    let alerta = await screen.findByRole("alertdialog");
    fireEvent.click(within(alerta).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(hooks.eliminarOpcion).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Quitar opción" }));
    alerta = await screen.findByRole("alertdialog");
    fireEvent.click(within(alerta).getByRole("button", { name: "Quitar opción" }));
    expect(hooks.eliminarOpcion).toHaveBeenCalledTimes(1);
    const [, opciones] = hooks.eliminarOpcion.mock.calls[0] as [unknown, { onSuccess: () => void }];
    act(() => opciones.onSuccess());
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  });

  it("ReglaScoringEliminar confirma eliminación y cierra al cancelar o completar", async () => {
    render(<ReglaScoringEliminar regla={regla} />);
    fireEvent.click(screen.getByRole("button", { name: "Eliminar regla: Industria objetivo" }));
    let alerta = await screen.findByRole("alertdialog");
    fireEvent.click(within(alerta).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(hooks.eliminarRegla).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Eliminar regla: Industria objetivo" }));
    alerta = await screen.findByRole("alertdialog");
    fireEvent.click(within(alerta).getByRole("button", { name: "Eliminar regla" }));
    expect(hooks.eliminarRegla).toHaveBeenCalledTimes(1);
    const [, opciones] = hooks.eliminarRegla.mock.calls[0] as [unknown, { onSuccess: () => void }];
    act(() => opciones.onSuccess());
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  });

  it("CamposAlmacenaje propaga onFechaInvalidaChange en ingreso y salida", () => {
    const onInv = vi.fn();
    const datos = {
      almacenaje_fecha_ingreso: null, almacenaje_fecha_salida: null, almacenaje_cantidad: null, almacenaje_notas: null,
    } as unknown as DatosSolicitud;
    render(<CamposAlmacenaje datos={datos} set={vi.fn()} onFechaInvalidaChange={onInv} />);
    const ingreso = screen.getByLabelText(/^Ingreso estimado/);
    const salida = screen.getByLabelText(/^Salida estimada/);
    fireEvent.change(ingreso, { target: { value: "99/99/2026" } });
    fireEvent.blur(ingreso);
    fireEvent.change(salida, { target: { value: "99/99/2026" } });
    fireEvent.blur(salida);
    expect(onInv).toHaveBeenCalledWith("ingreso", true);
    expect(onInv).toHaveBeenCalledWith("salida", true);
  });

  it("SolicitudPricingGenerales y SolicitudPricingRuta propagan fecha inválida", () => {
    const onInv = vi.fn();
    const datos = {
      solicitante_id: "u-1", fecha: "2026-10-08", cliente: "Acme", servicio: "Marítimo",
      origen: "México", destino: "China", pol: null, pod: null, fecha_tentativa_carga: null, delivery: null,
    } as unknown as DatosSolicitud;
    const { unmount } = render(<SolicitudPricingGenerales datos={datos} set={vi.fn()} onFechaInvalidaChange={onInv} />);
    const fecha = screen.getByLabelText(/^Fecha\s*\*?$/);
    fireEvent.change(fecha, { target: { value: "99/99/2026" } });
    fireEvent.blur(fecha);
    expect(onInv).toHaveBeenCalledWith("fecha", true);
    unmount();

    render(<SolicitudPricingRuta datos={datos} set={vi.fn()} onFechaInvalidaChange={onInv} />);
    const carga = screen.getByLabelText("Fecha tentativa de carga");
    fireEvent.change(carga, { target: { value: "99/99/2026" } });
    fireEvent.blur(carga);
    expect(onInv).toHaveBeenCalledWith("carga", true);
  });

  it("SolicitudPricingDialog deshabilita Revisar tarifario cuando hay una fecha inválida", () => {
    render(<SolicitudPricingDialog open onOpenChange={vi.fn()} oportunidadId="op-1" clienteNombre="Acme" />);
    const fecha = screen.getByLabelText(/^Fecha\s*\*?$/);
    fireEvent.change(fecha, { target: { value: "99/99/2026" } });
    fireEvent.blur(fecha);
    expect(screen.getByRole("button", { name: "Revisar tarifario" })).toBeDisabled();
  });

  it("NuevoContactoDialog actualiza correo con autoComplete email y sin spellCheck", () => {
    render(<NuevoContactoDialog open onOpenChange={vi.fn()} />);
    const email = screen.getByLabelText("Correo");
    fireEvent.change(email, { target: { value: "contacto@acme.mx" } });
    expect(email).toHaveValue("contacto@acme.mx");
    expect(email).toHaveAttribute("autocomplete", "email");
    expect(email).toHaveAttribute("spellcheck", "false");
  });
});
