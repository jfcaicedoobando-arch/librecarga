import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useNuevoClienteController } from "../useNuevoClienteController";

const mock = vi.hoisted(() => ({ create: vi.fn(), upload: vi.fn() }));
vi.mock("@/features/cliente/hooks/useClientes", () => ({ useCreateCliente: () => ({ mutateAsync: mock.create }) }));
vi.mock("@/features/cliente/services/clienteDocumentos", () => ({ subirDocumentoCliente: mock.upload }));
vi.mock("@/features/cliente/services/csf", () => ({ parseCsf: vi.fn() }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifySuccess: vi.fn(), notifyError: vi.fn() }));

function preparar() {
  const close = vi.fn();
  const hook = renderHook(() => useNuevoClienteController(close));
  act(() => {
    hook.result.current.handleTipoPersona("extranjero");
    hook.result.current.handleChange("nombre", "Cliente de prueba");
    hook.result.current.handleChange("cp", "77013");
    hook.result.current.handleChange("contacto", "Contacto de prueba");
    hook.result.current.handleChange("email", "prueba@example.com");
    hook.result.current.handleChange("telefono", "5555555555");
  });
  return { ...hook, close };
}

describe("alta nacional y extranjera", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mock.create.mockResolvedValue({ id: "prueba", organization_id: "org-prueba" });
  });

  it("propone los tres datos fiscales al elegir extranjero sin borrar el contacto", () => {
    const { result } = preparar();
    expect(result.current.form).toMatchObject({ rfc: "XEXX010101000", regimen_fiscal: "616", uso_cfdi_default: "S01", contacto: "Contacto de prueba" });
    expect(result.current.isStep1Valid).toBe(true);
  });

  it("crea un extranjero sin exigir ni subir una CSF mexicana", async () => {
    const { result, close } = preparar();
    act(() => result.current.handleNext());
    expect(result.current.docsRequeridosCompletos).toBe(true);
    await act(async () => { await result.current.handleSave(); });
    expect(mock.create).toHaveBeenCalledWith(expect.objectContaining({ rfc: "XEXX010101000", regimen_fiscal: "616", uso_cfdi_default: "S01" }));
    expect(mock.upload).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
    expect(result.current.tipoPersona).toBe("nacional");
  });

  it("al volver a nacional retira las sugerencias y vuelve a exigir CSF", async () => {
    const { result } = preparar();
    act(() => result.current.handleTipoPersona("nacional"));
    expect(result.current.form).toMatchObject({ rfc: "", regimen_fiscal: "", uso_cfdi_default: "G03", contacto: "Contacto de prueba" });
    act(() => {
      result.current.handleChange("rfc", "XAXX010101000");
      result.current.handleChange("regimen_fiscal", "601");
    });
    act(() => result.current.handleNext());
    expect(result.current.docsRequeridosCompletos).toBe(false);
    await act(async () => { await result.current.handleSave(); });
    expect(mock.create).not.toHaveBeenCalled();
  });

  it("no guarda extranjeros si falta contacto o el código postal es inválido", async () => {
    const { result } = preparar();
    act(() => {
      result.current.handleChange("contacto", "");
      result.current.handleChange("cp", "1234");
      result.current.setStep(2);
    });
    await act(async () => { await result.current.handleSave(); });
    expect(mock.create).not.toHaveBeenCalled();
  });
});