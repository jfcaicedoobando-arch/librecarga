import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { FreshnessBadge } from "../FreshnessBadge";

describe("FreshnessBadge", () => {
  it("renderiza la hora de actualización y ejecuta onRefresh", () => {
    const onRefresh = vi.fn();
    render(<FreshnessBadge updatedAt={Date.UTC(2026, 11, 7, 16, 0, 0)} onRefresh={onRefresh} />);
    expect(screen.getByText(/Actualizado/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /actualizar datos/i }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("no renderiza nada sin updatedAt ni onRefresh", () => {
    const { container } = render(<FreshnessBadge />);
    expect(container.firstChild).toBeNull();
  });
});
