import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { HallazgoSummary } from "../HallazgoSummary";
import type { AuditoriaRevision, HallazgoAuditoria } from "@/features/auditoria/types";

const hallazgoBase: HallazgoAuditoria = {
  embarque_id: "emb-1",
  expediente: "EXP-SUM-1",
  cliente_nombre: "ACME",
  modo: "Marítimo",
  estado: "En tránsito",
  eta: null,
  regla: "docs_faltantes",
  severidad: "alto",
  detalle: "Falta BL",
  documentos_faltantes: ["BL"],
};

describe("HallazgoSummary", () => {
  it("HallazgoSummary muestra Alert de advertencia cuando snoozeActivo y expediente en font-mono", () => {
    render(
      <HallazgoSummary
        hallazgo={hallazgoBase}
        snoozeActivo
        revisionExistente={{
          snoozed_until: "2099-12-31",
          snooze_motivo: "En espera de cliente",
        } as AuditoriaRevision}
      />,
    );
    expect(screen.getByText("EXP-SUM-1")).toHaveClass("font-mono");
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Silenciado hasta 2099-12-31");
    expect(alert).toHaveTextContent("En espera de cliente");
  });
});
