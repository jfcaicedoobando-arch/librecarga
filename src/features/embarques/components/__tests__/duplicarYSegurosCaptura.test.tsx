import { createRef, useState, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import DialogDuplicarEmbarque from "../DialogDuplicarEmbarque";
import { SeguroFormCamposPrincipales } from "../SeguroFormCamposPrincipales";
import { SeguroFormCamposAdicionales } from "../SeguroFormCamposAdicionales";
import type { EmbarqueRow } from "@/features/embarques/hooks";
import type { SeguroEmbarqueInput } from "@/features/embarques/services/seguros";

vi.mock("react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router")>();
  return { ...actual, useNavigate: () => vi.fn() };
});
vi.mock("@/features/catalogos/hooks", () => ({
  useTiposContenedor: () => ({ data: [{ id: "tc1", code: "40HC", name: "40' High Cube" }] }),
}));
const mutacion = vi.hoisted(() => vi.fn(async () => []));
vi.mock("@/features/embarques/hooks", () => ({
  useDuplicarEmbarque: () => ({ mutateAsync: mutacion, isPending: false }),
}));
vi.mock("@/components/shared/FormDialogShell", () => ({
  FormDialogShell: ({ children, footer, open }: { children: ReactNode; footer: ReactNode; open: boolean }) =>
    open ? <div>{children}{footer}</div> : null,
}));

const embarqueStub = {
  id: "emb-1",
  expediente: "EXP-2026-001",
  contenedor: "MSCU123",
  tipo_contenedor: "40HC",
  peso_kg: 1000,
  volumen_m3: 20,
  piezas: 10,
} as unknown as EmbarqueRow;

function SegurosHarness() {
  const [form, setForm] = useState<Omit<SeguroEmbarqueInput, "embarque_id">>({
    aseguradora: "Aseguradora",
    numero_poliza: "POL-1",
    certificado_url: null,
    cobertura_descripcion: null,
    suma_asegurada: 0,
    deducible: 0,
    prima: 0,
    moneda: "MXN",
    vigencia_desde: "2026-01-01",
    vigencia_hasta: "2026-12-31",
    contacto: null,
    notas: null,
    proveedor_factura_id: null,
  });
  const setField = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((prev) => ({ ...prev, [k]: v }));

  return (
    <>
      <SeguroFormCamposPrincipales form={form} setField={setField} />
      <SeguroFormCamposAdicionales
        form={form}
        setField={setField}
        sumaRequerida={false}
        sumaInvalida={false}
        sumaRef={createRef<HTMLInputElement>()}
      />
    </>
  );
}

describe("embarques · claves estables al duplicar y decimales en póliza", () => {
  it("conserva el nodo DOM de la copia sobreviviente al quitar la primera copia", () => {
    render(<DialogDuplicarEmbarque embarque={embarqueStub} open onOpenChange={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: /Agregar copia/ }));
    const segundaPeso = screen.getByLabelText("Peso en kilogramos de la copia 2");
    fireEvent.change(segundaPeso, { target: { value: "250." } });
    expect(segundaPeso).toHaveValue("250.");

    fireEvent.click(screen.getByRole("button", { name: "Quitar copia 1" }));

    const sobreviviente = screen.getByLabelText("Peso en kilogramos de la copia 1");
    expect(sobreviviente).toBe(segundaPeso);
    expect(sobreviviente).toHaveValue("250.");
  });

  it("OPE-05 valida ISO y envía la numeración capturada", async () => {
    mutacion.mockClear();
    render(<DialogDuplicarEmbarque embarque={embarqueStub} open onOpenChange={vi.fn()} />);
    const numero = screen.getByLabelText("Número de contenedor de la copia 1");
    expect(numero).toHaveValue("");
    fireEvent.change(numero, { target: { value: "MSCU-COPIA1" } });
    fireEvent.click(screen.getByRole("button", { name: "Duplicar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("cuatro letras");
    expect(mutacion).not.toHaveBeenCalled();
    fireEvent.change(numero, { target: { value: "fscu1234567" } });
    fireEvent.click(screen.getByRole("button", { name: "Duplicar" }));
    await waitFor(() => expect(mutacion).toHaveBeenCalledWith(expect.objectContaining({
      copias: [expect.objectContaining({ num_contenedor: "FSCU1234567" })],
    })));
  });

  it("OPE-06 conserva la captura en una recarga y reinicia al cambiar de expediente o reabrir", () => {
    const dialogo = (id: string, open: boolean) =>
      <DialogDuplicarEmbarque embarque={{ ...embarqueStub, id }} open={open} onOpenChange={vi.fn()} />;
    const { rerender } = render(dialogo("A", true));
    const numero = () => screen.getByLabelText("Número de contenedor de la copia 1");
    fireEvent.change(numero(), { target: { value: "FSCU1234567" } });
    rerender(dialogo("A", true));
    expect(numero()).toHaveValue("FSCU1234567");
    rerender(dialogo("B", true));
    expect(numero()).toHaveValue("");
    fireEvent.change(numero(), { target: { value: "FSCU1234568" } });
    rerender(dialogo("B", false));
    rerender(dialogo("B", true));
    expect(numero()).toHaveValue("");
  });

  it("ejecuta el callback de cancelar en el botón Cancelar", () => {
    const onOpenChange = vi.fn();
    render(<DialogDuplicarEmbarque embarque={embarqueStub} open onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("permite capturar decimales como 12.05 en prima, suma asegurada y deducible", () => {
    render(<SegurosHarness />);
    for (const label of [/Prima/, /Suma asegurada/, /Deducible/]) {
      const input = screen.getByLabelText(label);
      for (const val of ["12", "12.", "12.0", "12.05"]) {
        fireEvent.change(input, { target: { value: val } });
        expect(input).toHaveValue(val);
      }
    }
  });
});
