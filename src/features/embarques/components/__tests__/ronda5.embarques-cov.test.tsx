/** @vitest-environment jsdom */
import type { ReactNode } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { FormProvider, useForm } from "react-hook-form";
import { describe, expect, it, vi } from "vitest";
import { fiscalCotizacionFixture } from "@/test/fixtures/snapshotFiscalCotizacion";
import { CerrarEmbarqueDialog, ReabrirEmbarqueDialog } from "../cierre/CierreDialogs";
import { BloqueMercancia } from "../secciones/BloqueMercancia";
import { AgregarDocumentoDialog } from "../tabDocumentos/AgregarDocumentoDialog";
import { RevisionFiscalEmbarque } from "../facturacion/RevisionFiscalEmbarque";

vi.mock("@/components/shared/FormDialogShell", () => ({
  FormDialogShell: ({ open, children, footer }: { open: boolean; children: ReactNode; footer: ReactNode }) =>
    open ? <div role="dialog">{children}{footer}</div> : null,
}));

vi.mock("@/features/embarques/hooks", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/embarques/hooks")>();
  return {
    ...actual,
    useCreateDocumentoEmbarque: () => ({ mutateAsync: vi.fn(), isPending: false }),
  };
});

vi.mock("../secciones/LabelHeredable", () => ({
  LabelHeredable: ({ htmlFor, children }: { htmlFor?: string; children: ReactNode }) => (
    <label htmlFor={htmlFor}>{children}</label>
  ),
}));

function MercanciaHarness() {
  const methods = useForm({
    defaultValues: {
      descripcionMercancia: "",
      tipoCarga: "",
      modo: "Marítimo",
      tipoServicio: "FCL",
      pesoKg: "",
      volumenM3: "",
      piezas: "",
    },
  });
  return (
    <FormProvider {...methods}>
      <BloqueMercancia errors={{}} onMsdsUpload={vi.fn()} />
    </FormProvider>
  );
}

describe("embarques · cobertura Ronda 5", () => {
  it("ejecuta Cancelar en CerrarEmbarqueDialog y ReabrirEmbarqueDialog", () => {
    const onCloseCerrar = vi.fn();
    const onCloseReabrir = vi.fn();
    const { rerender } = render(
      <CerrarEmbarqueDialog
        open
        onOpenChange={onCloseCerrar}
        confirmText=""
        onConfirmTextChange={vi.fn()}
        puedeConfirmar={false}
        isPending={false}
        onConfirm={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onCloseCerrar).toHaveBeenCalledWith(false);

    rerender(
      <ReabrirEmbarqueDialog
        open
        onOpenChange={onCloseReabrir}
        motivo=""
        onMotivoChange={vi.fn()}
        puedeConfirmar={false}
        isPending={false}
        onConfirm={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onCloseReabrir).toHaveBeenCalledWith(false);
  });

  it("ejecuta Cancelar en RevisionFiscalEmbarque cuando puede autorizar", () => {
    const responder = vi.fn();
    const fiscal = fiscalCotizacionFixture({ cliente_id: "moral" });
    render(
      <RevisionFiscalEmbarque
        propuesta={{ antes: fiscal, despues: fiscal, huella: "a".repeat(64), puede_autorizar: true }}
        clientes={[{ id: "moral", nombre: "Cliente moral" }]}
        responder={responder}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(responder).toHaveBeenCalledWith(null);
  });

  it("renderiza Select de tipo de carga con valor vacío sin advertencia", () => {
    render(<MercanciaHarness />);
    expect(screen.getByRole("combobox", { name: /Tipo de Carga/i })).toBeInTheDocument();
  });

  it("permite seleccionar tipo de documento en AgregarDocumentoDialog", () => {
    const onOpenChange = vi.fn();
    render(
      <AgregarDocumentoDialog
        open
        onOpenChange={onOpenChange}
        embarqueId="emb-1"
        modo="Marítimo"
        documentos={[]}
      />,
    );
    fireEvent.click(screen.getByRole("combobox", { name: "Tipo de documento" }));
    fireEvent.click(screen.getByRole("option", { name: "Otro (nombre personalizado)…" }));
    expect(screen.getByRole("combobox", { name: "Tipo de documento" })).toHaveTextContent("Otro (nombre personalizado)…");
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
