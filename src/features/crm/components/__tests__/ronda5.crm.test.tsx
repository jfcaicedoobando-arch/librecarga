import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PropiedadCrm } from "@/features/crm/services/propiedadesCrm";
import { CampoPropiedad } from "@/features/crm/components/objetos/CampoPropiedad";
import { CampoFecha } from "@/features/crm/components/pricing/CamposPricing";
import { TableroDialog } from "@/features/crm/components/reportes/TableroDialog";
import { OpcionesEditor } from "@/features/crm/components/propiedades/OpcionesEditor";

const dlgMock = vi.hoisted(() => ({ forceNullClose: false }));
vi.mock("@/components/shared/formDialogCloseContext", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/shared/formDialogCloseContext")>();
  return {
    ...actual,
    useFormDialogCerrar: () => {
      const real = actual.useFormDialogCerrar();
      return dlgMock.forceNullClose ? null : real;
    },
  };
});

vi.mock("@/features/crm/hooks/usePropiedadesCrm", () => ({
  useOpcionPropiedad: () => ({ mutate: vi.fn(), isPending: false }),
}));

const propFecha: PropiedadCrm = {
  id: "fecha-cierre",
  objeto: "empresa",
  clave: "fecha_cierre",
  etiqueta: "Fecha de cierre",
  tipo: "fecha",
  orden: 0,
  obligatoria: false,
  archivada: false,
  opciones: [],
};

describe("Ronda 5 — CRM UI guards", () => {
  it("CampoPropiedad no guarda null al salir de una fecha inválida en el mismo tick de blur", () => {
    const onGuardar = vi.fn();
    render(
      <CampoPropiedad
        prop={propFecha}
        valor={{ propiedad_id: propFecha.id, valor_texto: null, valor_numero: null, valor_fecha: "2026-05-10", opcion_ids: null, updated_at: "v1" }}
        disabled={false}
        onGuardar={onGuardar}
      />,
    );
    const input = screen.getByLabelText("Fecha de cierre");
    fireEvent.change(input, { target: { value: "99/99/2026" } });
    fireEvent.blur(input);
    expect(onGuardar).not.toHaveBeenCalled();
  });

  it("CampoPropiedad permite limpiar una fecha intencionalmente cuando el input queda vacío", async () => {
    const onGuardar = vi.fn();
    render(
      <CampoPropiedad
        prop={propFecha}
        valor={{ propiedad_id: propFecha.id, valor_texto: null, valor_numero: null, valor_fecha: "2026-05-10", opcion_ids: null, updated_at: "v1" }}
        disabled={false}
        onGuardar={onGuardar}
      />,
    );
    const input = screen.getByLabelText("Fecha de cierre");
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.blur(input);
    await waitFor(() => expect(onGuardar).toHaveBeenCalledWith(null, "v1"));
  });

  it("CampoFecha muestra el mensaje de error una sola vez sin duplicar role=alert", () => {
    render(
      <CampoFecha
        id="eta-solicitud"
        label="ETA solicitada"
        value=""
        onChange={vi.fn()}
        error="Captura la fecha"
      />,
    );
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.getByRole("alert")).toHaveTextContent("Captura la fecha");
  });

  it("TableroDialog envía mediante form, incluye Cancelar y respeta estado guardando", async () => {
    const onGuardar = vi.fn();
    const onOpenChange = vi.fn();
    const ui = (
      <TableroDialog
        open
        onOpenChange={onOpenChange}
        tablero={{ id: "t1", nombre: "Ventas" }}
        guardando={false}
        onGuardar={onGuardar}
      />
    );
    const { rerender } = render(ui);
    const input = screen.getByLabelText("Nombre del tablero");
    fireEvent.change(input, { target: { value: "Ventas Q1" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(onGuardar).toHaveBeenCalledWith("Ventas Q1");
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    const confirm = await screen.findByRole("alertdialog");
    fireEvent.click(within(confirm).getByRole("button", { name: /Descartar/i }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    dlgMock.forceNullClose = true;
    rerender(<TableroDialog open onOpenChange={onOpenChange} tablero={{ id: "t1", nombre: "Otras" }} guardando={false} onGuardar={onGuardar} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    dlgMock.forceNullClose = false;
    expect(onOpenChange).toHaveBeenCalledTimes(2);
  });

  it("OpcionesEditor alterna la vista de opciones archivadas", () => {
    const prop: PropiedadCrm = {
      id: "sel",
      objeto: "empresa",
      clave: "fuente",
      etiqueta: "Fuente",
      tipo: "seleccion",
      orden: 0,
      obligatoria: false,
      archivada: false,
      opciones: [{ id: "op1", etiqueta: "Vieja", orden: 0, archivada: true, reemplaza_a: null }],
    };
    render(<OpcionesEditor prop={prop} />);
    fireEvent.click(screen.getByRole("button", { name: "Ver archivadas" }));
    expect(screen.getByDisplayValue("Vieja")).toBeVisible();
    expect(screen.getByRole("button", { name: "Ocultar archivadas" })).toBeVisible();
  });
});
