import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { calcularResumenConceptos } from "@/features/cxp/utils/resumenConceptos";
import type { FacturaCxP } from "@/features/cxp/services";

vi.mock("@/features/cxp/hooks/useAprobarFactura", () => ({
  useAprobarFactura: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/shared/useOrgActiva", () => ({
  useOrgActiva: () => ({ organizationId: "org-1" }),
}));
vi.mock("@/features/cxp/hooks", () => ({
  useBuscarEmbarquesPorTexto: () => ({ data: [], isLoading: false, isError: false, isFetching: false, refetch: vi.fn() }),
  useSugerirEmbarquesProveedor: () => ({ data: [], isLoading: false, isError: false, isFetching: false, refetch: vi.fn() }),
}));
vi.mock("@/features/anticipos-proveedor/hooks/useAnticipoProveedorMutations", () => ({
  useVincularAnticipoEmbarque: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

import { StatusActionBar } from "../DialogDetallePagosProveedor.actionbar";
import { HeaderWithTooltip } from "../DialogDetallePagosProveedor.parts";
import { EditarConceptosButton } from "../EditarConceptosButton";
import { EmbarqueAnticipoPicker } from "@/features/anticipos-proveedor/components/EmbarqueAnticipoPicker";
import { VincularEmbarqueAnticipoDialog } from "@/features/anticipos-proveedor/components/VincularEmbarqueAnticipoDialog";
import { ConceptosTotalesResumen } from "../ConceptosTotalesResumen";
import { CategoriaContableSection } from "../FacturaProveedorFormFields.categoria";
import { CanceladaBanner } from "../InfoFacturaSection.parts";
import { DesgloseFiscalBlock } from "../InfoFacturaSection.blocks";
import { SugerirEmbarqueBlock } from "../SugerirEmbarqueBlock";
import { AccessibleFileDropzone } from "../AccessibleFileDropzone";
import { VincularConceptoAvisos } from "../VincularConceptoAvisos";
import { VincularConceptoRow } from "../VincularConceptoRow";
import { ImportesEdicionConceptos } from "../ImportesEdicionConceptos";
import { Sheet } from "@/components/ui/sheet";
import { HeaderPanel, ResumenGrid } from "@/features/compras/routes/_sections/ConciliacionDetalleSections";

const facturaBase = {
  id: "f1", folio_interno: "FP-1", proveedor_nombre: "Prov",
  estado: "Vigente", estado_aprobacion: "pendiente",
  moneda: "USD", tipo_cambio_usd: 18.25, subtotal: 100, iva: 0, ieps: 0,
  retenciones: 0, total: 100, saldo: 100, pagado: 0,
} as unknown as FacturaCxP;

describe("R7 CxP tooltips, alerts y formateadores es-MX", () => {
  it("StatusActionBar agrega tabIndex=0 cuando Aprobar o Registrar pago están bloqueados", () => {
    const flags = { pagable: true, aprobada: false, puedeCerrarSinPago: false, puedeEliminar: false };
    const { rerender } = render(
      <TooltipProvider>
        <StatusActionBar
          factura={facturaBase} canEdit={false} puedeAprobar
          motivoBloqueoAprobacion="Mismo autor" flags={flags}
        />
      </TooltipProvider>,
    );
    expect(screen.getByRole("button", { name: "Aprobar factura" }).parentElement).toHaveAttribute("tabindex", "0");

    rerender(
      <TooltipProvider>
        <StatusActionBar
          factura={{ ...facturaBase, estado_aprobacion: "aprobada" }} canEdit={false}
          puedeAprobar={false} flags={flags} onPagar={vi.fn()}
        />
      </TooltipProvider>,
    );
    expect(screen.getByRole("button", { name: "Registrar pago" }).parentElement).toHaveAttribute("tabindex", "0");
  });

  it("HeaderWithTooltip y EditarConceptosButton permiten foco por teclado", () => {
    render(
      <TooltipProvider>
        <HeaderWithTooltip label="TC Pago" hint="Tipo de cambio" />
        <EditarConceptosButton
          facturaId="f1" folio="FP-1" moneda="MXN" subtotal={100}
          uuidFiscal="uuid-1" archivoXmlUrl={null} estado="Vigente" pagado={0}
        />
      </TooltipProvider>,
    );
    expect(screen.getByText("TC Pago")).toHaveAttribute("tabindex", "0");
    expect(screen.getByText("TC Pago").querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByRole("button", { name: "Editar conceptos" }).parentElement).toHaveAttribute("tabindex", "0");
  });

  it("VincularEmbarqueAnticipoDialog marca isDirty al cambiar embarque y confirma descarte en Cancelar", () => {
    const onOpenChange = vi.fn();
    const { rerender } = render(
      <QueryClientProvider client={new QueryClient()}>
        <VincularEmbarqueAnticipoDialog
          open onOpenChange={onOpenChange}
          anticipo={{ id: "a1", embarque_id: "e1", embarque_expediente: "EXP-1" } as never}
        />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    onOpenChange.mockClear();
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <VincularEmbarqueAnticipoDialog
          open onOpenChange={onOpenChange}
          anticipo={{ id: "a1", embarque_id: "e1", embarque_expediente: "EXP-1" } as never}
        />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Quitar/ }));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(screen.getByRole("button", { name: /Descartar/i })).toBeVisible();
  });

  it("EmbarqueAnticipoPicker, SugerirEmbarqueBlock y Category/Cancel/Resumen renderizan Alert", () => {
    const resumen = calcularResumenConceptos([{ monto: 100, cantidad: 1, iva: 0, ieps: 0 }], { total: 150 });
    const onSeleccionar = vi.fn();
    render(
      <MemoryRouter>
        <EmbarqueAnticipoPicker value="e1" expediente="EXP-1" onChange={vi.fn()} />
        <SugerirEmbarqueBlock
          proveedorId="p1" proveedorNombre="Prov" organizationId="org-1"
          seleccionado={{ embarqueId: "e1", expediente: "EXP-1", concepto: "Flete" }}
          onSeleccionar={onSeleccionar}
        />
        <ConceptosTotalesResumen resumen={resumen} moneda="MXN" />
        <CategoriaContableSection
          value="c1" onChange={vi.fn()} categorias={[{ id: "c1", nombre: "COGS" }]}
          bloqueada motivo="Fijada por buzón" onDesbloquear={vi.fn()}
        />
        <CanceladaBanner fecha="2026-10-01T10:00:00Z" motivo="Error fiscal" />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole("alert")).toHaveLength(2);
    expect(screen.getAllByRole("status")).toHaveLength(3);
    fireEvent.change(screen.getByLabelText("Descripción del concepto a crear"), { target: { value: "Maniobras" } });
    fireEvent.click(screen.getByRole("button", { name: "Cambiar" }));
    expect(onSeleccionar).toHaveBeenCalledWith({ embarqueId: "e1", expediente: "EXP-1", concepto: "Maniobras" });
    expect(onSeleccionar).toHaveBeenCalledWith(null);
  });

  it("ImportesEdicionConceptos y ConciliacionDetalleSections usan SectionHeading y tabular-nums", () => {
    const montos = { subtotal: 100, iva: 16, ieps: 0, retenciones: 0, total: 116 };
    render(
      <>
        <ImportesEdicionConceptos
          anterior={montos} nuevo={montos} moneda="MXN"
          globales={{ iva: "0", ieps: "0" }} mostrarGlobales={false} onGlobales={vi.fn()}
        />
        <Sheet open>
          <HeaderPanel
            embarque={{ expediente: "EXP-1", estado_conciliacion: "completa", moneda: "MXN", cliente_nombre: "ACME" } as never}
            onOpenEmbarque={vi.fn()}
          />
          <ResumenGrid
            totalesPorMoneda={[]} huerfanas={2}
            resumenEstatus={{ sin_match: 0, parcial: 0, conciliado: 1, excedente: 0, no_comparable: 0, ajuste: 0 } as never}
          />
        </Sheet>
      </>,
    );
    expect(screen.getByRole("heading", { level: 3, name: "Importes antes y después de guardar" })).toBeVisible();
    expect(screen.getByText("2")).toHaveClass("tabular-nums");
  });

  it("AccessibleFileDropzone, DesgloseFiscalBlock, VincularConceptoAvisos y VincularConceptoRow usan es-MX", () => {
    const file = new File([new Uint8Array(1234 * 1024)], "factura.pdf", { type: "application/pdf" });
    render(
      <TooltipProvider>
        <AccessibleFileDropzone
          file={file} onFile={vi.fn()} accept=".pdf" prompt="Subir"
          helpText="PDF" selectLabel="Elegir" clearLabel="Quitar"
        />
        <DesgloseFiscalBlock f={facturaBase} />
        <VincularConceptoAvisos
          sinTc={false} monedaCosto="USD" facturaMoneda="MXN" mismaMoneda={false}
          excede={false} cotizadoEnFactura={1825} implicito={18.25} desviado={false}
        />
        <VincularConceptoRow
          concepto={{ id: "c1", concepto: "Flete", monto: 100, moneda: "USD", embarque_id: "e1", expediente: "EXP-1" } as never}
          seleccion={undefined} onToggle={vi.fn()} onChangeMonto={vi.fn()}
          facturaMoneda="MXN" tc={{ usdMxn: 18.25, eurMxn: null }} tcFecha="2026-10-01"
        />
      </TooltipProvider>,
    );
    expect(screen.getByText(/1,234\.0 KB/)).toBeVisible();
    expect(screen.getByText(/· TC 18\.2500/)).toBeVisible();
    expect(screen.getByText(/T\/C aplicado: 18\.2500/)).toBeVisible();
    expect(screen.getByText(/T\/C DOF 18\.2500/)).toBeVisible();
  });
});
