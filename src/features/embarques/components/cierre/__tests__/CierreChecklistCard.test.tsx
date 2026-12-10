import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { CierreChecklistCard } from "../CierreChecklistCard";

describe("Checklist de embarque cerrado", () => {
  it("presenta las reglas como referencia al cerrar, sin atribuir una fecha o versión", () => {
    const view = render(<CierreChecklistCard checks={[]} isLoading={false} embarqueId="actual" />);
    expect(screen.queryByText(/El embarque está cerrado/)).toBeNull();
    view.rerender(<CierreChecklistCard checks={[]} isLoading={false} embarqueId="actual" informativo />);
    expect(screen.getByText(/El embarque está cerrado/)).toBeInTheDocument();
    expect(screen.queryByText(/antes de que existieran/)).toBeNull();
  });
});
