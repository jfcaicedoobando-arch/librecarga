import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MarcarRevisadoDialog } from "../MarcarRevisadoDialog";
import type { HallazgoAuditoria } from "@/features/auditoria/types";

const ctrlState = vi.hoisted(() => ({
  cargando: false,
  agregandoComentario: false,
  accion: "",
  comentario: "",
  snoozeHasta: "",
  snoozeMotivo: "",
  yaRevisado: false,
  snoozeActivo: false,
  forceNullClose: false,
}));

vi.mock("@/components/shared/formDialogCloseContext", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/shared/formDialogCloseContext")>();
  return {
    ...actual,
    useFormDialogCerrar: () => {
      const real = actual.useFormDialogCerrar();
      return ctrlState.forceNullClose ? null : real;
    },
  };
});

vi.mock("@/features/auditoria/hooks", () => ({
  useMarcarRevisadoController: () => ({
    ...ctrlState,
    setAccion: vi.fn(),
    setComentario: vi.fn(),
    setSnoozeHasta: vi.fn(),
    setSnoozeMotivo: vi.fn(),
    minSnoozeDate: "2026-10-02",
    comentarios: [],
    loadingComentarios: false,
    marcando: false,
    desmarcando: false,
    snoozeando: false,
    handleGuardar: vi.fn(),
    handleEliminar: vi.fn(),
    handleAgregarComentario: vi.fn(),
    handleSnooze: vi.fn(),
    handleQuitarSnooze: vi.fn(),
  }),
}));

const hallazgo: HallazgoAuditoria = {
  embarque_id: "emb-1",
  expediente: "EXP-100",
  cliente_nombre: "ACME",
  modo: "Marítimo",
  estado: "En tránsito",
  eta: "2026-10-15",
  regla: "docs_faltantes",
  severidad: "alto",
  detalle: "Falta BL",
  documentos_faltantes: [],
};

describe("MarcarRevisadoDialog", () => {
  beforeEach(() => {
    ctrlState.cargando = false;
    ctrlState.agregandoComentario = false;
    ctrlState.accion = "";
    ctrlState.comentario = "";
    ctrlState.snoozeHasta = "";
    ctrlState.snoozeMotivo = "";
    ctrlState.forceNullClose = false;
  });

  it("cierra el diálogo al presionar Cerrar cuando no está ocupado", () => {
    ctrlState.forceNullClose = true;
    const onOpenChange = vi.fn();
    render(
      <MarcarRevisadoDialog
        hallazgo={hallazgo}
        revisionExistente={null}
        open
        onOpenChange={onOpenChange}
      />,
    );
    const cerrar = screen.getAllByRole("button", { name: "Cerrar" }).find((b) => b.textContent === "Cerrar");
    if (!cerrar) throw new Error("No se encontró el botón Cerrar del pie");
    expect(cerrar).toBeEnabled();
    fireEvent.click(cerrar);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("deshabilita Cerrar mientras agrega un comentario", () => {
    ctrlState.agregandoComentario = true;
    render(
      <MarcarRevisadoDialog
        hallazgo={hallazgo}
        revisionExistente={null}
        open
        onOpenChange={vi.fn()}
      />,
    );
    const cerrar = screen.getAllByRole("button", { name: "Cerrar" }).find((b) => b.textContent === "Cerrar");
    expect(cerrar).toBeDisabled();
  });
});
