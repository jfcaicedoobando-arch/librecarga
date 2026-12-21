import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { PendingCfdi } from "../../hooks/useNuevaFacturaProveedorForm.helpers";
import type { FacturaFormValues } from "../../types";
import { CotejoFacturaPdf } from "../CotejoFacturaPdf";

const values: FacturaFormValues = {
  provId: "p1", provNombre: "Empresa Uno", folio: "IN-001", emision: "2026-05-07",
  vencimiento: "2026-05-07", diasCredito: 0, moneda: "USD", tc: "18", subtotal: "120.10",
  iva: "0", ieps: "0", retenciones: "0", categoriaId: "", notas: "",
};
const pending: PendingCfdi = {
  origen: "pdf_ia", pdfFile: new File(["datos privados"], "privado.pdf"), xmlFile: null, uuid: "",
  nombreEmisorDetectado: "Empresa UNO", rfcEmisor: "privado",
  lecturaPdf: { proveedorId: "p1", folio: "IN-001", fecha: "2026-05-07", moneda: "USD", total: 120.1 },
};

describe("cotejo del gasto internacional", () => {
  it("detecta las cinco diferencias sin publicar el archivo o su identificador", () => {
    const cambios = { ...values, provId: "p2", folio: "IN-002", emision: "2026-05-08", moneda: "EUR" as const };
    const { rerender } = render(<CotejoFacturaPdf pending={pending} values={cambios} total={120.11} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(5);
    expect(screen.getByRole("status")).toHaveTextContent("120.10");
    expect(screen.getByRole("status")).not.toHaveTextContent(/privado/);
    expect(screen.queryByRole("link")).toBeNull();
    rerender(<CotejoFacturaPdf pending={pending} values={values} total={120.1} />);
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("avisa de una sugerencia sin moneda ni Tax ID y deja intacta la captura XML", () => {
    const parcial = { ...pending, rfcEmisor: "", lecturaPdf: { ...pending.lecturaPdf!, moneda: "" } };
    const { rerender } = render(<CotejoFacturaPdf pending={parcial} values={values} total={120.1} />);
    expect(screen.getByRole("status")).toHaveTextContent("Sin identificación fiscal");
    expect(screen.getByRole("status")).toHaveTextContent("Moneda. Sin lectura fiable.");
    rerender(<CotejoFacturaPdf pending={{ ...pending, origen: "cfdi" }} values={values} total={120.1} />);
    expect(screen.queryByRole("status")).toBeNull();
  });
});
