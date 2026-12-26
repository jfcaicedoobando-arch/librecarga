import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { FacturaEntranteRow } from "../FacturaEntranteRow";
import type { FacturaEntranteRow as Fila } from "@/features/cxp/services";

const row: Fila = {
  id: "ent-1",
  embarque_id: "emb-1",
  organization_id: "org-1",
  archivo_path: "org-1/emb-1/doc.pdf",
  archivo_hash: "hash-1",
  nombre_archivo: "factura.pdf",
  xml_path: null,
  xml_nombre: null,
  uuid_fiscal: null,
  rfc_emisor: "AAA010101AAA",
  folio_serie: "A-100",
  fecha_emision: "2026-10-01",
  nota: null,
  estado: "pendiente",
  proveedor_id: "prov-1",
  proveedor_factura_id: null,
  folio_detectado: null,
  total_detectado: 1160,
  subtotal_detectado: 1000,
  moneda_detectada: "MXN",
  monto_declarado: null,
  moneda_declarada: null,
  sin_costo_capturado: false,
  rechazo_motivo: null,
  subido_por: null,
  capturado_por: null,
  created_at: "2026-10-01T12:00:00Z",
  embarques: { expediente: "EXP-100", operador: "op@test.com" },
  proveedores: { nombre: "Proveedor Norte", origen_proveedor: "nacional" },
};

it("abre la vista previa al hacer clic en los datos del documento", () => {
  const onVer = vi.fn();
  render(
    <MemoryRouter>
      <TooltipProvider>
        <FacturaEntranteRow
          row={row}
          puedeProcesar
          onVer={onVer}
          onVerXml={vi.fn()}
          onCapturar={vi.fn()}
          onCrearFactura={vi.fn()}
          onRechazar={vi.fn()}
        />
      </TooltipProvider>
    </MemoryRouter>,
  );

  fireEvent.click(screen.getByRole("button", { name: /Proveedor Norte/ }));
  expect(onVer).toHaveBeenCalledWith(row);
});
