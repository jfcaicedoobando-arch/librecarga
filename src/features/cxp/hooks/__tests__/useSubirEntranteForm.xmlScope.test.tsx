import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useSubirEntranteForm } from "../useSubirEntranteForm";

const mocks = vi.hoisted(() => ({ leer: vi.fn(), proveedor: vi.fn() }));
vi.mock("@/lib/domain/cfdiXmlMeta", () => ({
  extraerCfdiXmlMetaDeArchivo: mocks.leer,
  metaCfdiUtil: () => true,
}));
vi.mock("@/features/proveedor/services/duplicadoRfc", () => ({ findProveedorByRfcEnOrg: mocks.proveedor }));

function diferido<T>() {
  let resolver!: (value: T) => void;
  const promesa = new Promise<T>((resolve) => { resolver = resolve; });
  return { resolver, promesa };
}

const xml = (name: string) => new File(["<cfdi/>"], name + ".xml", { type: "application/xml" });

it("descarta el proveedor anterior y conserva las correcciones del operador", async () => {
  const anterior = diferido<{ id: string; nombre: string }>();
  mocks.leer.mockResolvedValueOnce({ subTotal: 100, rfcEmisor: "anterior", moneda: "USD" })
    .mockResolvedValueOnce({ subTotal: 200, rfcEmisor: "actual", moneda: "MXN" });
  mocks.proveedor.mockReturnValueOnce(anterior.promesa).mockResolvedValueOnce({ id: "actual", nombre: "Actual" });
  const { result } = renderHook(() => useSubirEntranteForm({ organizationId: "org" }));
  act(() => result.current.agregarArchivos([xml("anterior")]));
  await waitFor(() => expect(result.current.monedaDeclarada).toBe("USD"));
  act(() => {
    result.current.setMontoDeclarado(120);
    result.current.quitarXml();
  });
  act(() => result.current.agregarArchivos([xml("actual")]));
  await waitFor(() => expect(result.current.proveedor?.id).toBe("actual"));
  await act(async () => anterior.resolver({ id: "anterior", nombre: "Anterior" }));
  expect(result.current.proveedor?.id).toBe("actual");
  expect(result.current.monedaDeclarada).toBe("MXN");
  expect(result.current.montoDeclarado).toBe(120);
});

it("descarta una lectura que termina después de quitar el XML", async () => {
  const pendiente = diferido<{ subTotal: number; moneda: string }>();
  mocks.leer.mockReturnValueOnce(pendiente.promesa);
  const { result } = renderHook(() => useSubirEntranteForm({ organizationId: "org" }));
  act(() => result.current.agregarArchivos([xml("descartado")]));
  act(() => result.current.quitarXml());
  await act(async () => pendiente.resolver({ subTotal: 100, moneda: "USD" }));
  expect(result.current.xml).toBeNull();
  expect(result.current.montoDeclarado).toBeNull();
  expect(result.current.leyendoXml).toBe(false);
});
