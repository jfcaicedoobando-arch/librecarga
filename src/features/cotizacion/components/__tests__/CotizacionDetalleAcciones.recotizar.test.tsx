import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AppRole } from "@/types/appRole";
import { CotizacionDetalleAcciones } from "@/features/cotizacion/components/CotizacionDetalleSecciones";

vi.mock("@/features/cotizacion/components/CotizacionDetalleAccionesBotones", () => ({
  AccionesCaptura: () => null,
  AccionesBorradorOEnviada: () => null,
  AccionCrearEmbarque: () => null,
}));
vi.mock("@/features/cotizacion/components/versionado/RecotizarModal", () => ({
  RecotizarModal: () => null,
}));

function renderAcciones(rol: AppRole, tieneEmbarquesVinculados = false) {
  render(
    <CotizacionDetalleAcciones
      rol={rol}
      estado="Aceptada"
      esProspecto={false}
      numContenedores={1}
      cotizacionId="cotizacion-sintetica"
      tieneEmbarquesVinculados={tieneEmbarquesVinculados}
      total={100}
      onCambiarEstado={vi.fn()}
      onAbrirConvertir={vi.fn()}
    />,
  );
}

describe("Acción Re-cotizar", () => {
  it.each(["coordinador_logistico", "operador", "contador"] as const)(
    "oculta el botón cuando el rol efectivo es %s",
    (rol) => {
      renderAcciones(rol);
      expect(screen.queryByRole("button", { name: "Re-cotizar" })).not.toBeInTheDocument();
    },
  );

  it.each(["vendedor", "ejecutivo_pricing", "admin_org"] as const)(
    "muestra el botón para el rol aprobador %s",
    (rol) => {
      renderAcciones(rol);
      expect(screen.getByRole("button", { name: "Re-cotizar" })).toBeVisible();
    },
  );

  it("oculta el botón si ya existe un embarque vinculado", () => {
    renderAcciones("vendedor", true);
    expect(screen.queryByRole("button", { name: "Re-cotizar" })).not.toBeInTheDocument();
  });
});
