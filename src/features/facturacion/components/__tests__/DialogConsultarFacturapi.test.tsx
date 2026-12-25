import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DialogConsultarFacturapi } from "../detalle/DialogConsultarFacturapi";

const hook = vi.hoisted(() => ({
  mutate: vi.fn(),
  reset: vi.fn(),
  data: undefined as undefined | { remoto: { uuid: string } },
  isPending: false,
  isError: false,
  error: null as unknown,
}));

vi.mock("@/features/facturacion/hooks/useConsultarFacturapi", () => ({
  useConsultarFacturapi: () => hook,
}));
vi.mock("../detalle/DialogConsultarFacturapiResult", () => ({
  DialogConsultarFacturapiResult: () => <div data-testid="facturapi-result" />,
}));

describe("DialogConsultarFacturapi", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hook.data = undefined;
    hook.isPending = false;
    hook.isError = false;
    hook.error = null;
  });

  it("consulta al abrir, muestra resultado y cierra al pulsar Cerrar", () => {
    hook.data = { remoto: { uuid: "uuid-123" } };
    const onOpenChange = vi.fn();
    render(<DialogConsultarFacturapi facturaId="f-1" numero="F-001" open onOpenChange={onOpenChange} />);

    expect(hook.mutate).toHaveBeenCalledOnce();
    expect(screen.getByTestId("facturapi-result")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Abrir en FacturApi/ })).toHaveAttribute(
      "href",
      expect.stringContaining("uuid-123"),
    );

    fireEvent.click(screen.getAllByRole("button", { name: "Cerrar" })[0]);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("muestra estado de error cuando falla la consulta", () => {
    hook.isError = true;
    hook.error = new Error("fallo red");
    render(<DialogConsultarFacturapi facturaId="f-1" numero="F-001" open onOpenChange={vi.fn()} />);

    expect(screen.getByRole("alert")).toHaveTextContent("fallo red");
  });
});
