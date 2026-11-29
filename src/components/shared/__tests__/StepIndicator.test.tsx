import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { StepIndicator } from "@/components/shared/StepIndicator";

const STEPS = [
  { num: 1, title: "Datos Generales", shortTitle: "Generales" },
  { num: 2, title: "Costos y utilidad", shortTitle: "Costos" },
  { num: 3, title: "Cotización del cliente", shortTitle: "Cliente" },
  { num: 4, title: "Resumen" },
];

describe("<StepIndicator />", () => {
  it("mantiene el título completo accesible aunque muestre el corto", () => {
    render(<StepIndicator steps={STEPS} currentStep={3} />);

    expect(screen.getByLabelText("Progreso del asistente")).toBeInTheDocument();
    expect(screen.getByLabelText("Paso actual 3: Cotización del cliente")).toBeInTheDocument();
  });

  it("muestra la etiqueta corta cuando el paso la tiene", () => {
    render(<StepIndicator steps={STEPS} currentStep={3} />);

    expect(screen.getByText("Cliente")).toBeInTheDocument();
    expect(screen.queryByTitle("Cotización del cliente")).not.toBeInTheDocument();
    expect(screen.getByText("Cotización del cliente")).toBeInTheDocument();
  });

  it("muestra el título completo cuando no hay etiqueta corta", () => {
    render(<StepIndicator steps={STEPS} currentStep={4} />);

    expect(screen.getByText("Resumen")).toBeInTheDocument();
    expect(screen.queryByTitle("Resumen")).not.toBeInTheDocument();
  });

  it("usa el título completo en el aria-label de los pasos navegables", () => {
    render(<StepIndicator steps={STEPS} currentStep={4} onStepClick={(s) => s} />);

    expect(screen.getByRole("button", { name: "Ir al paso 1: Datos Generales" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ir al paso 3: Cotización del cliente" })).toBeInTheDocument();
  });

  it("permite saltar hasta maxReachableStep y navegar con flechas de teclado", () => {
    const onStepClick = vi.fn();
    render(<StepIndicator steps={STEPS} currentStep={2} maxReachableStep={3} onStepClick={onStepClick} />);

    const btn1 = screen.getByRole("button", { name: "Ir al paso 1: Datos Generales" });
    const btn3 = screen.getByRole("button", { name: "Ir al paso 3: Cotización del cliente" });
    expect(screen.queryByRole("button", { name: /Ir al paso 4/ })).not.toBeInTheDocument();

    btn1.focus();
    fireEvent.keyDown(btn1, { key: "ArrowRight" });
    expect(document.activeElement).toBe(btn3);

    fireEvent.click(btn3);
    expect(onStepClick).toHaveBeenCalledWith(3);
  });
});
