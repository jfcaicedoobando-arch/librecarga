import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { EmbarquesPendientesAdminCard } from "../EmbarquesPendientesAdminCard";

const state = vi.hoisted(() => ({ refetch: vi.fn() }));
vi.mock("@/features/dashboard/hooks/useEmbarquesPendientesAdmin", () => ({
  useEmbarquesPendientesAdmin: () => ({ isLoading: false, isError: true, refetch: state.refetch }),
}));

it("TAB-01 avisa cuando falla el conteo y permite reintentar", () => {
  render(<EmbarquesPendientesAdminCard enabled />);
  expect(screen.getByRole("alert")).toHaveTextContent("No se pudieron consultar");
  expect(screen.queryByText("No hay embarques pendientes")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
  expect(state.refetch).toHaveBeenCalledOnce();
});
