import { describe, it, expect, vi } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";
import { useEnvioDocumentoForm, type EnvioFormState } from "@/hooks/emails";
import { resetSessionCaches } from "@/lib/auth/sessionCacheRegistry";

const formState: EnvioFormState = {
  destinatarios: [{ email: "a@b.com" }],
  ccEmails: ["yo@x.com"],
  asunto: "Asunto inicial",
  mensaje: "",
  marcarEnviada: false,
  contactos: [],
  loadingContactos: false,
  errorContactos: false,
  reintentarContactos: vi.fn(),
  seleccionados: {},
  setSeleccionados: vi.fn(),
  emailManual: "",
  setEmailManual: vi.fn(),
  emailsManualesAgregados: [],
  agregarManual: vi.fn(),
  pushManual: vi.fn(),
  quitarManual: vi.fn(),
  userEmail: "yo@x.com",
  ccManual: "",
  setCcManual: vi.fn(),
  setAsunto: vi.fn(),
  setMensaje: vi.fn(),
  setMarcarEnviada: vi.fn(),
};

vi.mock("@/hooks/emails/useEnvioDocumentoForm", () => ({
  useEnvioDocumentoForm: vi.fn(() => formState),
}));

vi.mock("@/components/shared/emails/DestinatariosPicker", () => ({
  DestinatariosPicker: () => <div data-testid="destinatarios-picker" />,
}));

const cerrarState = vi.hoisted(() => ({ sinContexto: false }));
vi.mock("@/components/shared/formDialogCloseContext", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/shared/formDialogCloseContext")>();
  return {
    ...actual,
    useFormDialogCerrar: () => {
      const real = actual.useFormDialogCerrar();
      return cerrarState.sinContexto ? null : real;
    },
  };
});

import { EnviarDocumentoDialog } from "../EnviarDocumentoDialog";

describe("EnviarDocumentoDialog", () => {
  const baseProps = {
    open: true,
    onOpenChange: vi.fn(),
    clienteId: "cl-1",
    titulo: "Enviar factura",
    buildAsuntoInicial: () => "Asunto inicial",
    onEnviar: vi.fn(),
  };

  it("renderiza título y botones", () => {
    render(<EnviarDocumentoDialog {...baseProps} />);
    expect(screen.getByText("Enviar factura")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Enviar/ })).toBeEnabled();
    expect(screen.getByTestId("destinatarios-picker")).toBeInTheDocument();
  });

  it("botón Enviar llama onEnviar con payload", async () => {
    const onEnviar = vi.fn();
    render(<EnviarDocumentoDialog {...baseProps} onEnviar={onEnviar} />);
    fireEvent.click(screen.getByRole("button", { name: /Enviar/ }));
    expect(onEnviar).toHaveBeenCalledTimes(1);
    const [payload] = onEnviar.mock.calls[0];
    expect(payload.asunto).toBe("Asunto inicial");
    expect(payload.destinatarios).toHaveLength(1);
  });

  it("Cancelar cierra el dialog", () => {
    const onOpenChange = vi.fn();
    render(<EnviarDocumentoDialog {...baseProps} onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByRole("button", { name: /Cancelar/ }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("EnviarDocumentoDialog ejecuta el fallback onCancelar cuando no hay cierre guardado del shell", () => {
    const onOpenChange = vi.fn();
    cerrarState.sinContexto = true;
    try {
      render(<EnviarDocumentoDialog {...baseProps} onOpenChange={onOpenChange} />);
      fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
      expect(onOpenChange).toHaveBeenCalledWith(false);
    } finally {
      cerrarState.sinContexto = false;
    }
  });

  it("reinicia el borrador montado cuando cambia el ámbito de sesión", async () => {
    const { rerender } = render(<EnviarDocumentoDialog {...baseProps} />);
    const mensaje = screen.getByLabelText("Mensaje (opcional)");
    rerender(<EnviarDocumentoDialog {...baseProps} loading />);
    expect(screen.getByLabelText("Mensaje (opcional)")).toBe(mensaje);
    await act(async () => resetSessionCaches());
    expect(screen.getByLabelText("Mensaje (opcional)")).not.toBe(mensaje);
  });

  it("muestra 'Reenviar' cuando esReenvio=true", () => {
    render(<EnviarDocumentoDialog {...baseProps} esReenvio />);
    expect(screen.getByRole("button", { name: /Reenviar/ })).toBeInTheDocument();
  });

  it("muestra toggle 'marcar como enviada' cuando mostrarMarcarEnviada", () => {
    const setMarcarEnviada = vi.fn();
    vi.mocked(useEnvioDocumentoForm).mockReturnValueOnce({ ...formState, setMarcarEnviada });
    render(<EnviarDocumentoDialog {...baseProps} mostrarMarcarEnviada />);
    expect(screen.getByText(/Marcar el documento/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox"));
    expect(setMarcarEnviada).toHaveBeenCalledWith(true);
  });

  it("protege el envío a contactos registrados durante la consulta y al reintentar", () => {
    const onEnviar = vi.fn();
    const reintentarContactos = vi.fn();
    const mockForm = vi.mocked(useEnvioDocumentoForm);
    const conContacto = {
      ...formState,
      contactos: [{ id: "cl-1", nombre: "Cliente", contacto: "Cliente", email: "a@b.com", tipo: null }],
      ccEmails: [],
      userEmail: null,
    };
    mockForm.mockReturnValueOnce({ ...conContacto, loadingContactos: true });
    const props = { ...baseProps, soloContactosRegistrados: true, onEnviar };
    const { rerender } = render(<EnviarDocumentoDialog {...props} />);
    const enviar = () => screen.getByRole("button", { name: "Enviar" });
    expect(enviar()).toBeDisabled();

    mockForm.mockReturnValueOnce({ ...conContacto, errorContactos: true, reintentarContactos });
    rerender(<EnviarDocumentoDialog {...props} />);
    expect(enviar()).toBeDisabled();
    expect(screen.getByText("No pudimos consultar los contactos")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(reintentarContactos).toHaveBeenCalledOnce();

    mockForm.mockReturnValueOnce({ ...conContacto, ccManual: "externo@x.com" });
    rerender(<EnviarDocumentoDialog {...props} />);
    expect(enviar()).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("Retira o corrige los correos señalados");
    expect(onEnviar).not.toHaveBeenCalled();

    mockForm.mockReturnValueOnce(conContacto);
    rerender(<EnviarDocumentoDialog {...props} />);
    expect(enviar()).toBeEnabled();
  });
});
