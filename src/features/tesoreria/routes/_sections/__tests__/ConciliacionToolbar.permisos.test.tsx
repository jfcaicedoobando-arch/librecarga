import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { createRef, type ComponentProps } from "react";
import { ConciliacionToolbar } from "@/features/tesoreria/routes/_sections/ConciliacionToolbar";

/**
 * Espejo UI de la política RLS de `bbva_movimientos`: sólo tesorería y los
 * administradores pueden capturar/importar movimientos. Antes la UI ofrecía la
 * acción a cualquier rol de finanzas (p.ej. contador) y la base respondía 42501.
 */
function renderToolbar(puedeCapturar: boolean, opciones?: Partial<ComponentProps<typeof ConciliacionToolbar>>) {
  return render(
    <ConciliacionToolbar
      cuentas={[{ id: "c1", banco: "BBVA", alias: "Principal", moneda: "MXN" }]}
      cuentaId="c1"
      onCuentaChange={vi.fn()}
      filtro={{ estado: "Pendiente", onEstadoChange: vi.fn() }}
      pendientesCount={2}
      isAutoConciliando={false}
      onConciliarExactos={vi.fn()}
      onAbrirManual={vi.fn()}
      fileRef={createRef<HTMLInputElement>()}
      onFile={vi.fn()}
      importando={false}
      permisos={{ capturar: puedeCapturar, revisar: false }}
      {...opciones}
    />,
  );
}

describe("<ConciliacionToolbar /> permisos de captura", () => {
  it("distingue cuentas cargando, error y lista vacía con nombres accesibles", () => {
    const reintentar = vi.fn();
    const carga = renderToolbar(true, { cuentas: [], cuentaId: "", cuentasLoading: true });
    expect(screen.getByRole("combobox", { name: "Cuenta bancaria" })).toHaveTextContent("Cargando cuentas…");
    expect(screen.queryByText("No hay cuentas activas")).not.toBeInTheDocument();
    carga.unmount();

    const error = renderToolbar(true, { cuentas: [], cuentaId: "", cuentasError: true, onRetryCuentas: reintentar });
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudieron consultar las cuentas bancarias.");
    expect(screen.getByRole("combobox", { name: "Estado de conciliación" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(reintentar).toHaveBeenCalledOnce();
    error.unmount();

    renderToolbar(true, { cuentas: [], cuentaId: "" });
    expect(screen.getByText("No hay cuentas activas")).toBeInTheDocument();
  });

  it("muestra movimiento manual e importar cuando el rol puede capturar", () => {
    const fileRef = createRef<HTMLInputElement>();
    const onConciliar = vi.fn();
    renderToolbar(true, { fileRef, onConciliarExactos: onConciliar, permisos: { capturar: true, revisar: true, piloto: false } });
    expect(screen.getByRole("button", { name: /movimiento manual/i })).toBeInTheDocument();
    const input = fileRef.current!;
    const clickSpy = vi.spyOn(input, "click");
    fireEvent.click(screen.getByRole("button", { name: /importar/i }));
    expect(clickSpy).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: /conciliar coincidencias únicas/i }));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });

  it("selecciona los movimientos registrados o vinculados sin iniciar una conciliación", async () => {
    const cambiarEstado = vi.fn();
    const conciliar = vi.fn();
    renderToolbar(true, {
      filtro: { estado: "Pendiente", onEstadoChange: cambiarEstado },
      onConciliarExactos: conciliar,
    });
    const selector = screen.getByRole("combobox", { name: "Estado de conciliación" });
    fireEvent.keyDown(selector, { key: "ArrowDown" });
    const registrados = await screen.findByRole("option", { name: "Registrados o vinculados" });
    fireEvent.keyDown(registrados, { key: "Enter" });
    expect(cambiarEstado).toHaveBeenCalledExactlyOnceWith("Conciliado");
    expect(conciliar).not.toHaveBeenCalled();
  });

  it("oculta las acciones de escritura y explica por qué cuando el rol es de lectura", () => {
    renderToolbar(false);
    expect(screen.queryByRole("button", { name: /movimiento manual/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /importar/i })).not.toBeInTheDocument();
    expect(screen.getByText(/sólo tesorería puede capturar/i)).toBeInTheDocument();
  });
});

it("deja al operador reintentar la modalidad bancaria sin ofrecer importación durante la espera", () => {
  const onRetryPiloto = vi.fn();
  renderToolbar(true, { permisos: { capturar: true, revisar: true, piloto: null, onRetryPiloto } });
  expect(screen.queryByRole("button", { name: /Importar XLSX/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Volver a verificar empresa" }));
  expect(onRetryPiloto).toHaveBeenCalledOnce();
});
