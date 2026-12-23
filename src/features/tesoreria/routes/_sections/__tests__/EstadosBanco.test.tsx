import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { DataTable } from "@/components/shared/DataTable";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { MovimientoBBVA } from "@/features/tesoreria/services";
import { estadoCuentaColumns } from "../estadoCuentaColumns";
import { crearMovimientoColumns } from "../movimientoColumns";

const automatico: MovimientoBBVA = {
  id: "operacion", fecha: "2026-02-01", concepto: "Flete", referencia: "QA-01", saldo: null,
  abono: 100, cargo: 0, origen: "sistema", cuenta_bancaria_id: "cuenta", estado_conciliacion: "Conciliado",
  organization_id: "demo", hash_dedupe: "cobro-qa", importado_en: "2026-02-02T12:00:00Z", importado_por: null,
  conciliado_at: null, conciliado_por: null, deleted_at: null, deleted_by: null, motivo_ignorar: "",
  pago_factura_id: null, pago_factura_lote_id: null, pago_proveedor_id: null, pago_proveedor_lote_id: null,
  traspaso_id: null, anticipo_proveedor_id: null,
};
const extracto = { ...automatico, id: "banco", origen: "estado_cuenta", hash_dedupe: "bbva-v2-" + "a".repeat(40) };

it("ordena la conciliación por el estado que ve el operador sin cambiar la marca técnica", () => {
  const columna = crearMovimientoColumns(vi.fn(), "MXN").find(c => c.id === "estado");
  if (!columna || !("accessorFn" in columna)) throw new Error("Falta el estado de conciliación.");
  expect(columna.accessorFn(automatico, 0)).toBe("Registrado");
  expect(columna.accessorFn(extracto, 1)).toBe("Vinculado al banco");
  expect(automatico.estado_conciliacion).toBe("Conciliado");
});

it("el estado de cuenta muestra registro cuando el auxiliar carece de evidencia de un cruce", () => {
  const columnas = estadoCuentaColumns("MXN", vi.fn());
  const columna = columnas.find(c => c.id === "estado");
  const movimiento = { ...automatico, saldo_corrido: 100 };
  if (!columna || !("accessorFn" in columna)) throw new Error("Falta el estado visible en el extracto.");
  expect(columna.accessorFn(movimiento, 0)).toBe("Registrado");
  render(<TooltipProvider><DataTable columns={columnas} data={[movimiento]} rowKey={m => m.id} /></TooltipProvider>);
  expect(screen.getByText("Registrado").closest("[data-domain]")).toHaveAttribute("data-domain", "conciliacion");
  expect(screen.queryByText("Conciliado")).toBeNull();
});
