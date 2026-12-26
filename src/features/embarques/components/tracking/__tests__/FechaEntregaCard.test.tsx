import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { FechaEntregaCard } from "../FechaEntregaCard";

const state = vi.hoisted(() => ({
  role: "coordinador_logistico", historialOk: true, cargando: false, docsOk: true, pendiente: false,
  docs: [] as { id: string; archivo: string | null; nombre: string }[], mutate: vi.fn(), refetch: vi.fn(),
}));
vi.mock("@/hooks/shared/useDiaNegocio", () => ({ useDiaNegocio: () => "2026-12-10" }));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ role: state.role }) }));
vi.mock("../../../hooks/useFechasEntrega", () => ({
  useFechasEntrega: () => ({
    mutation: { mutate: state.mutate, isPending: false },
    historial: { isSuccess: state.historialOk, isPending: state.cargando, isError: !state.historialOk && !state.cargando,
      data: state.pendiente ? [{ id: "p", estado: "pendiente", motivo: "Fecha correcta", fecha_propuesta: "2026-12-01",
        solicitado_en: "2026-12-03T10:00:00Z" }] : [], refetch: state.refetch },
  }),
}));
vi.mock("../../../hooks/useEmbarqueDetalleSecciones", () => ({
  useEmbarqueDocumentosDetalle: () => ({ isSuccess: state.docsOk, isError: !state.docsOk, data: state.docs, refetch: state.refetch }),
}));
const card = <FechaEntregaCard embarqueId="embarque-1" llegada={null} />;
describe("Corrección de la entrega", () => {
  beforeEach(() => {
    Object.assign(state, { role: "coordinador_logistico", historialOk: true, cargando: false, docsOk: true, pendiente: false, docs: [] });
    vi.clearAllMocks();
  });
  it("exige historial exitoso para solicitar y resolver, incluso con datos anteriores", () => {
    state.historialOk = false; state.cargando = true;
    const view = render(card);
    expect(screen.queryByRole("button", { name: "Solicitar corrección" })).toBeNull();
    state.cargando = false;
    view.rerender(<FechaEntregaCard embarqueId="embarque-1" llegada={null} />);
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(state.refetch).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "Solicitar corrección" })).toBeNull();
    state.role = "gerente_operaciones"; state.pendiente = true;
    view.rerender(<FechaEntregaCard embarqueId="embarque-1" llegada={null} />);
    expect(screen.queryByRole("button", { name: "Aprobar corrección" })).toBeNull();
  });
  it("describe el mínimo de la resolución y lo exige para aprobar", () => {
    state.role = "gerente_operaciones"; state.pendiente = true;
    render(card);
    const motivo = screen.getByRole("textbox", { name: "Motivo de la resolución" });
    expect(motivo).toHaveAccessibleDescription(/al menos 10 caracteres/);
    fireEvent.change(motivo, { target: { value: "123456789" } });
    expect(screen.getByRole("button", { name: "Aprobar corrección" })).toBeDisabled();
    fireEvent.change(motivo, { target: { value: "1234567890" } });
    fireEvent.click(screen.getByRole("button", { name: "Aprobar corrección" }));
    expect(state.mutate).toHaveBeenCalledWith({ aprobar: true, motivo: "1234567890", solicitud: "p" }, expect.anything());
  });
  it("retiene la captura al seguir editando y sólo la descarta tras confirmar", () => {
    render(card);
    fireEvent.click(screen.getByRole("button", { name: "Solicitar corrección" }));
    fireEvent.change(screen.getByLabelText("Motivo de la solicitud"), { target: { value: "Dato capturado" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    fireEvent.click(screen.getByRole("button", { name: "Seguir editando" }));
    expect(screen.getByLabelText("Motivo de la solicitud")).toHaveValue("Dato capturado");
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    fireEvent.click(screen.getByRole("button", { name: "Descartar solicitud" }));
    fireEvent.click(screen.getByRole("button", { name: "Solicitar corrección" }));
    expect(screen.getByLabelText("Motivo de la solicitud")).toHaveValue("");
  });
  it("distingue documentos sin archivo, error y evidencia elegible", () => {
    state.docs = [{ id: "doc", nombre: "Pendiente", archivo: null }];
    const view = render(card);
    fireEvent.click(screen.getByRole("button", { name: "Solicitar corrección" }));
    expect(screen.getByRole("link", { name: /Adjuntar evidencia/ })).toHaveAttribute("href", "/embarques/embarque-1?tab=documentos");
    fireEvent.click(screen.getByRole("button", { name: "Actualizar documentos" }));
    expect(state.refetch).toHaveBeenCalledOnce();
    expect(screen.getByRole("combobox")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Enviar solicitud" })).toBeDisabled();
    state.docsOk = false;
    view.rerender(<FechaEntregaCard embarqueId="embarque-1" llegada={null} />);
    expect(screen.queryByRole("link", { name: /Adjuntar evidencia/ })).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudieron consultar los documentos");
    state.docsOk = true; state.docs[0].archivo = "evidencia.pdf";
    view.rerender(<FechaEntregaCard embarqueId="embarque-1" llegada={null} />);
    const combo = screen.getByRole("combobox", { name: "Evidencia de entrega" });
    expect(combo).toBeEnabled();
    fireEvent.keyDown(combo, { key: "Enter" });
    fireEvent.click(screen.getByRole("option", { name: "Pendiente" }));
    fireEvent.change(screen.getByLabelText("Motivo de la solicitud"), { target: { value: "Motivo válido de prueba" } });
    const fecha = screen.getByLabelText("Fecha propuesta");
    fireEvent.change(fecha, { target: { value: "99/99/9999" } });
    fireEvent.blur(fecha);
    expect(screen.getByRole("button", { name: "Enviar solicitud" })).toBeDisabled();
    fireEvent.change(fecha, { target: { value: "05/12/2026" } });
    fireEvent.blur(fecha);
    expect(screen.getByRole("button", { name: "Enviar solicitud" })).toBeEnabled();
  });
});
