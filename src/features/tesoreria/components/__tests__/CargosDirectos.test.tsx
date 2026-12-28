import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { cargoDirecto, uuidDelSoporte } from "../../domain/cargosDirectos";
import type { Linea } from "../../domain/evidencia";
import type { MovimientoBBVA } from "../../domain/conciliacionTypes";
import { CopiarUuidSoporte } from "../CopiarUuidSoporte";
import { CargosDirectosLista, ResumenConciliacionCards } from "../ResumenConciliacionCards";

const uuid = "A4000000-0000-40A0-8000-000000000001";
const revision = { soporte: "CFDI", detalle: "IVA. UUID " + uuid.toLowerCase() + ".", naturaleza: "IVA bancario", aclaracion: false };
const mov = { id: "m", cargo: 0.64, abono: 0, estado_conciliacion: "Pendiente" } as MovimientoBBVA;
const fila = { importe: -0.64, revision, vinculos: [{ id: "v", movimiento: "m", importe: 0.64, motivo: "IVA" }] } as Linea;

describe("cargos directos", () => {
  it("rechaza aplicaciones ambiguas, parciales y pagos existentes", () => {
    expect(cargoDirecto(mov, fila)).toBe(true);
    expect(cargoDirecto({ ...mov, pago_proveedor_id: "p" }, fila)).toBe(false);
    expect(cargoDirecto(mov, { ...fila, revision: null })).toBe(false);
    expect(cargoDirecto(mov, { ...fila, revision: { ...revision, naturaleza: "Gasto" } })).toBe(false);
    expect(cargoDirecto(mov, { ...fila, revision: { ...revision, aclaracion: true } })).toBe(false);
    expect(cargoDirecto(mov, { ...fila, vinculos: [{ ...fila.vinculos[0], importe: 0.5 }] })).toBe(false);
    expect(cargoDirecto(mov, { ...fila, vinculos: [...fila.vinculos, ...fila.vinculos] })).toBe(false);
  });

  it("cuenta por separado sin modificar el total del servidor", () => {
    render(<><ResumenConciliacionCards moneda="MXN" isLoading={false} isError={false}
      retrying={false} onRetry={vi.fn()} resumen={{ total_movimientos: 5, pendientes: 2, conciliados: 3, ignorados: 0,
      cargos_pendientes: 4.64, abonos_pendientes: 0 }} /><CargosDirectosLista directos={[mov, { cargo: 4 }]} moneda="MXN" /></>);
    expect(screen.getByText(/Cargos directos en esta lista/)).toHaveTextContent(/2.*4.64/);
    expect(screen.getByText("5")).toBeVisible();
  });

  it("solo identifica el UUID único rotulado de un CFDI", () => {
    expect(uuidDelSoporte(revision)).toBe(uuid);
    expect(uuidDelSoporte(null)).toBeUndefined();
    expect(uuidDelSoporte({ ...revision, detalle: uuid })).toBeUndefined();
    expect(uuidDelSoporte({ ...revision, detalle: revision.detalle + " " + uuid })).toBeUndefined();
  });

  it("copia únicamente el identificador y permite recuperación manual", async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("permiso"));
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    try {
      render(<CopiarUuidSoporte uuid={uuid} />);
      fireEvent.click(screen.getByText("Copiar UUID"));
      expect(await screen.findByText("UUID copiado")).toBeVisible();
      expect(writeText).toHaveBeenCalledWith(uuid);
      fireEvent.click(screen.getByText("Copiar UUID"));
      expect(await screen.findByText(/manualmente/)).toBeVisible();
    } finally { vi.unstubAllGlobals(); }
  });
});
