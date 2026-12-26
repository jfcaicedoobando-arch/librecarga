import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { SnapshotFiscalCotizacion } from "../../../domain/snapshotFiscalCotizacion";
import type { CotizacionRow } from "../../../types";

const mutateMock = vi.fn();
vi.mock("../../../hooks/useRevisionFiscalCotizacion", () => ({
  useRevisionFiscalCotizacion: () => ({ isPending: false, mutate: mutateMock }),
}));
vi.mock("../../../hooks/wizard/usePricingScope", () => ({
  usePricingScope: () => ({ organizationId: "org-1", userId: "u-1" }),
}));
vi.mock("../../../hooks/wizard/useVistaFiscalCotizacion", () => ({
  useVistaFiscalCotizacion: () => ({
    estado: "confirmado",
    bloques: [{ moneda: "MXN", subtotal: 1000, iva: 160, ret_isr: 0, ret_iva: 0, total: 1160 }],
    motivos: [],
  }),
}));

import { RevisionFiscalCotizacion } from "../RevisionFiscalCotizacion";

const fiscal: SnapshotFiscalCotizacion = {
  schema_version: "cotizacion_fiscal_v1",
  estado: "confirmado",
  organization_id: "org-1",
  cliente_id: "cli-1",
  perfil_id: "perf-1",
  perfil_version: 1,
  regla_version: "r1",
  precision_version: "p1",
  conceptos_fingerprint: "fp-1",
  ambiente: "live",
  bloques: [{ moneda: "MXN", subtotal: 1000, iva: 160, ret_isr: 12.5, ret_iva: 0, total: 1147.5 }],
  motivos: [],
};

const cotizacion = {
  id: "cot-1",
  organization_id: "org-1",
  cliente_id: "cli-1",
  conceptos_venta: [],
} as unknown as CotizacionRow;

describe("RevisionFiscalCotizacion", () => {
  it("captura el motivo de revisión fiscal y habilita devolver a borrador", () => {
    render(<RevisionFiscalCotizacion cotizacion={cotizacion} fiscal={fiscal} />);
    fireEvent.click(screen.getByRole("button", { name: "Revisar ISR RESICO" }));

    const motivo = screen.getByLabelText(/Motivo de la revisión/i);
    const devolver = screen.getByRole("button", { name: "Devolver a borrador" });
    expect(devolver).toBeDisabled();

    fireEvent.change(motivo, { target: { value: "Cambio de régimen fiscal" } });
    expect(motivo).toHaveValue("Cambio de régimen fiscal");
    expect(devolver).toBeEnabled();
  });
});
