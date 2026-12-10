import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AdjuntosSolicitudPricing } from "../AdjuntosSolicitudPricing";
const refetch = vi.hoisted(() => vi.fn());
vi.mock("@/features/crm/hooks/useAdjuntosSolicitudPricing", () => ({
  useAdjuntosSolicitudPricing: () => ({ adjuntos: [], isLoading: false, isFetching: false, error: new Error("lectura"), subir: {}, refetch }),
}));
it("COM-H10 distingue una lectura fallida de una MSDS ausente", () => {
  render(<AdjuntosSolicitudPricing organizationId="org" solicitudId="sol" puedeAdjuntar={false} peligrosa />);
  expect(screen.getByText(/No se pudo verificar la hoja/)).toBeInTheDocument();
  expect(screen.queryByText(/falta hoja de seguridad/i)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
  expect(refetch).toHaveBeenCalledOnce();
});
