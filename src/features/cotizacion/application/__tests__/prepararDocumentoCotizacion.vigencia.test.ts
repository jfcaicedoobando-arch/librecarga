import { beforeEach, expect, it, vi } from "vitest";
import type { CotizacionRow } from "../../types";
import { prepararDocumentoCotizacion } from "../prepararDocumentoCotizacion";

const { inicio } = vi.hoisted(() => ({ inicio: vi.fn() }));
vi.mock("../../services/handoverProgramado", () => ({ fetchInicioTarifa: inicio }));
vi.mock("@/features/catalogos/services", () => ({ fetchTiposContenedor: async () => [] }));
vi.mock("@/pdf/emisor", () => ({ cargarEmisorDocumento: async () => ({ razonSocial: "QA" }) }));
vi.mock("../../services/escalasTarifa", () => ({ fetchEscalasTarifa: async () => ["MAD"] }));
vi.mock("@/lib/date/mx", () => ({ hoyMx: () => "2026-12-10" }));

function cotizacion(modo: string, tarifa_id: string | null = "tar") {
  return { modo, tarifa_id, organization_id: "org", folio: "QA-1" } as CotizacionRow;
}

beforeEach(() => { inicio.mockReset(); });

it.each(["Terrestre", "Aéreo", "Marítimo"])("RC116-006 · imprime el inicio futuro en modo %s", async (modo) => {
  inicio.mockResolvedValue("2026-12-11");
  const { props } = await prepararDocumentoCotizacion(cotizacion(modo), 0.16);
  expect(props.inicioTarifa).toBe("2026-12-11");
  expect(props.escalas).toEqual(modo === "Aéreo" ? ["MAD"] : undefined);
});

it("RC116-006 · conserva vigencia inclusiva y cotizaciones sin tarifa", async () => {
  inicio.mockResolvedValue("2026-12-10");
  expect((await prepararDocumentoCotizacion(cotizacion("Aéreo"), 0.16)).props.inicioTarifa).toBeNull();
  expect((await prepararDocumentoCotizacion(cotizacion("Terrestre", null), 0.16)).props.inicioTarifa).toBeNull();
  expect(inicio).toHaveBeenCalledOnce();
});

it("RC116-006 · una lectura fallida impide preparar un PDF sin la fecha exigida", async () => {
  inicio.mockRejectedValue(new Error("Vigencia no disponible"));
  await expect(prepararDocumentoCotizacion(cotizacion("Terrestre"), 0.16)).rejects.toThrow(/Vigencia/);
});
