/**
 * Q-04 — El botón "Aceptar" sólo debe verse cuando hay total > 0.
 * Regresión directa al caso reportado: borrador en $0.00 no debe ofrecer aceptar.
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CotizacionDetalleAcciones } from "@/features/cotizacion/components/CotizacionDetalleSecciones";

// Sólo se prueban permisos y acciones. El diálogo hijo no debe consultar un catálogo real.
vi.mock("@/features/catalogos/services/tiposContenedor", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/features/catalogos/services/tiposContenedor")>(),
  fetchTiposContenedor: vi.fn().mockResolvedValue([]),
}));

const baseProps = {
  esProspecto: false,
  numContenedores: 1,
  cotizacionId: "c1",
  version: 1,
  operacion: { tieneEmbarquesVinculados: false },
  onCambiarEstado: vi.fn(),
  onAbrirConvertir: vi.fn(),
};

type AccionesProps = Parameters<typeof CotizacionDetalleAcciones>[0];

function renderAcciones(overrides: Pick<AccionesProps, "estado" | "total" | "rol"> & Partial<AccionesProps>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <CotizacionDetalleAcciones {...baseProps} {...overrides} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("CotizacionDetalleAcciones", () => {
  it("Borrador con total $0.00 no muestra el botón Aceptar", () => {
    renderAcciones({ estado: "Borrador", total: 0, rol: "admin" });
    expect(screen.queryByRole("button", { name: /aceptar/i })).not.toBeInTheDocument();
  });

  it("Enviada con total > 0 sí muestra el botón Aceptar", () => {
    renderAcciones({ estado: "Enviada", total: 1500, rol: "admin" });
    expect(screen.getByRole("button", { name: /aceptar/i })).toBeInTheDocument();
  });

  it("R-02 — Solicitada ofrece 'Completar cotización'", () => {
    renderAcciones({ estado: "Solicitada", total: 0, rol: "admin" });
    expect(screen.getByRole("link", { name: /completar cotización/i })).toBeInTheDocument();
  });

  it("Aceptada con total en cero no ofrece Crear embarque y explica qué falta", () => {
    renderAcciones({ estado: "Aceptada", total: 0, rol: "admin" });
    expect(screen.queryByRole("button", { name: /crear embarque/i })).not.toBeInTheDocument();
    expect(screen.getByText(/falta capturar los conceptos de venta/i)).toBeInTheDocument();
  });

  it("R-08 — con total en cero explica por qué no se puede enviar", () => {
    renderAcciones({ estado: "Borrador", total: 0, rol: "admin" });
    expect(screen.queryByRole("button", { name: /marcar como enviada/i })).not.toBeInTheDocument();
    expect(screen.getByText(/al menos un concepto con importe/i)).toBeInTheDocument();
  });
});

/**
 * v13.823.277 — la UI no debe ofrecer acciones que la base de datos rechaza
 * con 42501. Espejo de `aceptar_cotizacion_version` y
 * `crear_embarque_borrador_core`.
 */
describe("CotizacionDetalleAcciones — permisos espejo de las RPC", () => {
  const puedenAceptar = ["gerente_comercial", "vendedor", "gerente_operaciones"] as const;
  const noPuedenAceptar = ["contador", "ejecutivo_pricing", "coordinador_logistico"] as const;

  for (const rol of puedenAceptar) {
    it(`${rol} ve Aceptar en Enviada (la RPC lo autoriza)`, () => {
      renderAcciones({ estado: "Enviada", total: 1500, rol });
      expect(screen.getByRole("button", { name: /aceptar/i })).toBeInTheDocument();
    });
  }

  for (const rol of noPuedenAceptar) {
    it(`${rol} NO ve Aceptar en Enviada (la RPC lo rechazaría)`, () => {
      renderAcciones({ estado: "Enviada", total: 1500, rol });
      expect(screen.queryByRole("button", { name: /aceptar/i })).not.toBeInTheDocument();
    });
  }

  // v13.823.306 — `crear_embarque_borrador_core` autoriza administración y
  // operación (incluye gerente_operaciones y coordinador_logistico); comercial
  // y finanzas siguen fuera.
  const sinCrearEmbarque = [
    "contador",
    "gerente_comercial",
    "vendedor",
    "ejecutivo_pricing",
  ] as const;
  const conCrearEmbarque = ["operador", "coordinador_logistico", "gerente_operaciones"] as const;

  for (const rol of sinCrearEmbarque) {
    it(`${rol} NO ve Crear embarque en Aceptada (la RPC lo rechazaría)`, () => {
      renderAcciones({ estado: "Aceptada", total: 1500, rol });
      expect(screen.queryByRole("button", { name: /crear embarque/i })).not.toBeInTheDocument();
    });
  }

  for (const rol of conCrearEmbarque) {
    it(`RC116-004 · ${rol} espera a la liberación del handover antes de crear un embarque`, () => {
      renderAcciones({ estado: "Aceptada", total: 1500, rol, operacion: { handoverPendiente: true } });
      expect(screen.queryByRole("button", { name: /crear embarque/i })).not.toBeInTheDocument();
    });

    it(`${rol} sí ve Crear embarque en Aceptada (la RPC lo autoriza)`, () => {
      renderAcciones({ estado: "Aceptada", total: 1500, rol });
      expect(screen.getByRole("button", { name: /crear embarque/i })).toBeInTheDocument();
    });
  }
});



describe("CotizacionDetalleAcciones — autorización interna agrupada", () => {
  it("un borrador sin autorización no permite enviar", () => {
    renderAcciones({ estado: "Borrador", total: 1500, rol: "admin" });
    expect(screen.queryByRole("button", { name: /marcar como enviada/i })).not.toBeInTheDocument();
    expect(screen.getByText("Sin autorizar")).toBeInTheDocument();
  });

  it("conserva el margen mostrado y permite enviar la autorización vigente", () => {
    renderAcciones({ estado: "Borrador", total: 1500, rol: "admin",
      autorizacionInterna: { autorizadaAt: "2026-11-01T00:00:00Z", margenAutorizado: 12 } });
    expect(screen.getByRole("button", { name: /marcar como enviada/i })).toBeInTheDocument();
    expect(screen.getByText("Autorizada · margen 12 %")).toBeInTheDocument();
  });

  it("un cliente especial evita la solicitud pero no libera a un prospecto", () => {
    renderAcciones({ estado: "Borrador", total: 1500, rol: "admin", esProspecto: true,
      autorizacionInterna: { clienteEspecial: true } });
    expect(screen.queryByRole("button", { name: /marcar como enviada/i })).not.toBeInTheDocument();
    expect(screen.getByText("Cliente especial: no requiere autorización")).toBeInTheDocument();
    expect(screen.queryByText("Sin autorizar")).not.toBeInTheDocument();
  });

  it("un cliente especial no prospecto puede enviar sin autorización previa", () => {
    renderAcciones({ estado: "Borrador", total: 1500, rol: "admin",
      autorizacionInterna: { clienteEspecial: true } });
    expect(screen.getByRole("button", { name: /marcar como enviada/i })).toBeInTheDocument();
  });

  it("Ronda 5 · Rechazar abre ConfirmActionDialog antes de llamar onCambiarEstado", async () => {
    const onCambiarEstado = vi.fn();
    renderAcciones({ estado: "Enviada", total: 1500, rol: "admin", onCambiarEstado });
    fireEvent.click(screen.getByRole("button", { name: /rechazar/i }));
    expect(onCambiarEstado).not.toHaveBeenCalled();
    expect(await screen.findByText("¿Rechazar esta cotización?")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar rechazo" }));
    expect(onCambiarEstado).toHaveBeenCalledWith("Rechazada");
  });
});
