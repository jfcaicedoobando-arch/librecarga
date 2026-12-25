import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { procesarCsfUpload } from "../../hooks/useNuevoProveedorController.csf";
import { ProveedorCsfUpdateButton } from "../ProveedorCsfUpdateButton";

const mock = vi.hoisted(() => ({
  org: "A", parse: vi.fn(), save: vi.fn(), error: vi.fn(), warning: vi.fn(), success: vi.fn(),
}));
vi.mock("@/hooks/shared/useOrgActiva", () => ({ useOrgActiva: () => ({ organizationId: mock.org }) }));
vi.mock("@/features/cliente/services/csf", () => ({ parseCsf: mock.parse }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifySuccess: mock.success, notifyError: mock.error, notifyWarning: mock.warning }));
vi.mock("@/components/shared/Hint", () => ({ Hint: ({ children }: { children: React.ReactNode }) => children }));

const proveedor = { id: "p", organization_id: "A", rfc: "AAA010101AAA" };
const pdf = new File(["%PDF-1.4"], "demo.pdf", { type: "application/pdf" });
const datos = { rfc: proveedor.rfc, nombre: " TRANSPORTE ", cp: "01234", estado: "CDMX", ciudad: "México",
  direccion: " CENTRO ", regimen_fiscal: "601" };

function setup() {
  const app = () => <ProveedorCsfUpdateButton proveedor={proveedor} onUpdate={mock.save} />;
  const vista = render(app());
  const cargar = () => fireEvent.change(vista.container.querySelector("input")!, { target: { files: [pdf] } });
  return { cargar, actualizar: () => vista.rerender(app()) };
}

beforeEach(() => {
  vi.resetAllMocks();
  mock.org = "A";
});

it("aplica únicamente campos fiscales compatibles de la organización activa", async () => {
  mock.parse.mockResolvedValue(datos);
  mock.save.mockResolvedValue(true);
  const { cargar } = setup();
  fireEvent.click(screen.getByText("Actualizar con CSF"));
  cargar();
  await waitFor(() => expect(mock.success).toHaveBeenCalledOnce());
  expect(mock.parse).toHaveBeenCalledWith(pdf, "A");
  expect(mock.save).toHaveBeenCalledWith("p", { nombre: "TRANSPORTE", cp: "01234", direccion: "CENTRO",
    ciudad: "México", estado: "CDMX", regimen_fiscal: "601" });
});

it("impide lectura y actualizaciones tardías de otra empresa", async () => {
  let terminar!: (valor: typeof datos) => void;
  mock.parse.mockImplementation(() => new Promise(resolve => { terminar = resolve; }));
  const { cargar, actualizar } = setup();
  cargar();
  mock.org = "B";
  actualizar();
  expect(screen.getByText("Actualizar con CSF")).toBeDisabled();
  await act(() => terminar(datos));
  cargar();
  expect(mock.parse).toHaveBeenCalledOnce();
  expect(mock.save).not.toHaveBeenCalled();
  expect(mock.success).not.toHaveBeenCalled();
});

it("controla errores del lector, RFC ausente, ajeno o ausencia de datos nuevos", async () => {
  mock.parse.mockRejectedValueOnce(new Error("Error de lectura")).mockResolvedValueOnce({})
    .mockResolvedValueOnce({ rfc: "XAXX010101000" }).mockResolvedValueOnce({ rfc: proveedor.rfc });
  const { cargar } = setup();
  for (const intento of [1, 2, 3]) {
    cargar();
    await waitFor(() => expect(mock.error).toHaveBeenCalledTimes(intento));
  }
  cargar();
  await waitFor(() => expect(mock.warning).toHaveBeenCalledOnce());
  expect(mock.save).not.toHaveBeenCalled();
});

it("el alta de proveedor sólo propone resultados o avisa de errores mientras siga vigente", async () => {
  mock.parse.mockResolvedValue(datos);
  expect(await procesarCsfUpload(pdf, "A", () => true)).toMatchObject({ rfc: proveedor.rfc, cp: "01234" });
  expect(await procesarCsfUpload(pdf, "A", () => false)).toBeNull();
  mock.parse.mockRejectedValue(new Error("Sin disponibilidad"));
  expect(await procesarCsfUpload(pdf, "A", () => false)).toBeNull();
  expect(await procesarCsfUpload(pdf, "A", () => true)).toBeNull();
  expect(mock.success).toHaveBeenCalledOnce();
  expect(mock.error).toHaveBeenCalledOnce();
});
