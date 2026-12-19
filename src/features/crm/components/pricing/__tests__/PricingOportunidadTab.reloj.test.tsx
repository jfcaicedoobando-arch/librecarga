// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PricingOportunidadTab } from "../PricingOportunidadTab";
import type { SolicitudPricingRow } from "@/features/crm/services/pricing/tiposPricing";

const mockSolicitudes: Partial<SolicitudPricingRow>[] = [
  { id: "s1", folio: "PR-1", estado: "sin_opcion", servicio: "Marítimo", enviada_at: "2026-10-01T12:00:00Z", vence_at: "2026-10-02T12:00:00Z", respondida_at: null },
  { id: "s2", folio: "PR-2", estado: "info_requerida", servicio: "Aéreo", enviada_at: "2026-10-01T12:00:00Z", vence_at: "2026-10-02T12:00:00Z", respondida_at: null },
];

vi.mock("@/features/crm/hooks/usePricingCrm", () => ({
  useSolicitudesOportunidad: () => ({ data: mockSolicitudes, isLoading: false, isFetching: false, refetch: vi.fn(), error: null }),
}));
vi.mock("../SolicitudPricingDetalle", () => ({ SolicitudPricingDetalle: () => null }));
vi.mock("../SolicitudPricingDialog", () => ({ SolicitudPricingDialog: () => null }));

describe("PricingOportunidadTab — estado del reloj SLA", () => {
  it("detiene el reloj en sin_opcion y lo pausa en info_requerida", () => {
    render(<PricingOportunidadTab oportunidadId="op-1" canEdit={false} />);
    expect(screen.getByText("Plazo detenido")).toBeInTheDocument();
    expect(screen.getByText("Plazo en pausa")).toBeInTheDocument();
  });
});
