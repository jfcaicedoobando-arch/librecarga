/** @vitest-environment jsdom */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { Settings } from "../Settings";

afterEach(cleanup);

describe("contabilidad Settings double-submit guard (FIN-M12)", () => {
  it("no invoca run.mutate cuando busy es true aunque se dispare submit del form", () => {
    const mutate = vi.fn();
    render(
      <Settings
        org="empresa-a"
        result={{ canManage: true, link: null } as never}
        busy={true}
        run={{ mutate } as never}
      />,
    );
    const input = screen.getByLabelText("Código temporal de LibrePaq");
    fireEvent.change(input, { target: { value: "CODE-123" } });
    fireEvent.submit(input.closest("form")!);
    expect(mutate).not.toHaveBeenCalled();
  });

  it("permite abrir y cancelar la confirmación de desvinculación sin mutar", () => {
    const mutate = vi.fn();
    render(
      <Settings
        org="empresa-a"
        result={{ canManage: true, link: { state: "paused", company: "LP-A", cutoff: null } } as never}
        busy={false}
        run={{ mutate } as never}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Desvincular empresa" }));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(mutate).not.toHaveBeenCalled();
  });
});
