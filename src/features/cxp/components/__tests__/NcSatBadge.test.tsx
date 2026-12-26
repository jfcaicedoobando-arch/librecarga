/** @vitest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";

const verificarMutate = vi.fn();
vi.mock("@/features/cxp/hooks/useVerificarUuidNcSat", () => ({
  useVerificarUuidNcSat: () => ({ mutate: verificarMutate, isPending: false }),
}));

import { NcSatBadge } from "../NcSatBadge";

describe("NcSatBadge", () => {
  it("NcSatBadge dispara verificar.mutate al pulsar Verificar en SAT", () => {
    verificarMutate.mockReset();
    render(
      <TooltipProvider>
        <NcSatBadge facturaId="fac-1" ncId="nc-1" uuidFiscal="a567c591-0bc3-42ca-bf15-405570a01ff7" />
      </TooltipProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Verificar en SAT" }));
    expect(verificarMutate).toHaveBeenCalledWith("nc-1");
  });
});
