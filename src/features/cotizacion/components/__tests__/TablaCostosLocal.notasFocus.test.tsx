/**
 * Regresión: editar campos que actualizan inmutablemente el estado en cada
 * pulsación (notas o proveedor) en filas sin `id` no debe cambiar la `key` de
 * React ni desmontar la fila tras la primera letra.
 */
import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import SeccionCostosInternosPLLocal from "../SeccionCostosInternosPLLocal";
import TablaCostosLocal from "../TablaCostosLocal";
import SeccionConceptosVentaCotizacion from "../SeccionConceptosVentaCotizacion";
import type { FilaCostoLocal } from "@/features/cotizacion/types";
import type { CostosAutoSync } from "@/features/cotizacion/hooks/wizard/useCostosAutoSync";
import type { ConceptoVentaCotizacion } from "@/features/cotizacion/hooks";

vi.mock("@/features/costeo", () => ({
  destinoDe: vi.fn(),
  origenDe: vi.fn(),
  etiquetaRutaCompleta: () => "Ruta prueba",
}));
vi.mock("@/features/cotizacion/components/conceptos/ProductoServicioSelect", () => ({
  ProductoServicioSelect: () => <span>Cargos Origen</span>,
}));
vi.mock("@/features/cotizacion/components/conceptos/UnidadMedidaSelect", () => ({
  UnidadMedidaSelect: () => <span>Contenedor</span>,
}));
vi.mock("@/features/cotizacion/components/conceptos/ConceptoDescripcionSelector", () => ({
  ConceptoDescripcionSelector: () => <span>Flete Marítimo</span>,
}));
vi.mock("@/features/catalogos/hooks", () => ({
  useTasaIVA: () => 0.16,
}));
vi.mock("@/features/configuracion/hooks/useIvaFrontera", () => ({
  useIvaFronteraHabilitada: () => false,
}));

const syncStub: CostosAutoSync = {
  tarifa: undefined,
  mostrarAvisoLclFcl: false,
  lclAutoCargado: false,
  desajuste: null,
  recalculando: false,
  recalcular: vi.fn(),
  conservarManuales: vi.fn(),
  errorCargaTarifa: false,
  reintentarCargaTarifa: vi.fn(),
  cargarTarifaElegida: vi.fn(),
};

const filaSinId = (concepto: string, notas = ""): FilaCostoLocal => ({
  concepto,
  moneda: "USD",
  proveedor: "MSC",
  cantidad: 1,
  costo_unitario: 128,
  precio_venta: 150,
  unidad_medida: "Contenedor",
  aplica_iva: false,
  notas,
});

function SeccionCostosConEstado({ iniciales }: { iniciales: FilaCostoLocal[] }) {
  const [filas, setFilas] = useState(iniciales);
  return <SeccionCostosInternosPLLocal filas={filas} setFilas={setFilas} sincronizacion={syncStub} />;
}

function TablaStandaloneConEstado() {
  const [filas, setFilas] = useState([filaSinId("Cargos Origen")]);
  return (
    <TablaCostosLocal
      filas={filas}
      filasMoneda={filas}
      moneda="USD"
      title="Costos en USD"
      icon={<span />}
      totales={{ totalCosto: 128, totalVenta: 150, profit: 22, porcentaje: 14.7 }}
      onUpdate={(gi, field, value) =>
        setFilas((prev) => prev.map((f, i) => (i === gi ? { ...f, [field]: value } : f)))
      }
      onAdd={() => {}}
      onRemove={(gi) => setFilas((prev) => prev.filter((_, i) => i !== gi))}
    />
  );
}

function VentasConEstado() {
  const [conceptosUSD, setConceptosUSD] = useState<ConceptoVentaCotizacion[]>([
    {
      descripcion: "Cargos Origen",
      cantidad: 1,
      precio_unitario: 150,
      total: 150,
      unidad_medida: "Contenedor",
      moneda: "USD",
      aplica_iva: false,
      notas: "",
    },
  ]);
  const [conceptosMXN, setConceptosMXN] = useState<ConceptoVentaCotizacion[]>([
    {
      descripcion: "Despacho Aduanal",
      cantidad: 1,
      precio_unitario: 3000,
      total: 3000,
      unidad_medida: "Servicio",
      moneda: "MXN",
      aplica_iva: true,
      notas: "",
    },
  ]);

  const actualizar = (setter: React.Dispatch<React.SetStateAction<ConceptoVentaCotizacion[]>>) =>
    (idx: number, campo: string, valor: string | number | boolean) =>
      setter((prev) => prev.map((c, i) => (i === idx ? { ...c, [campo]: valor } : c)));

  return (
    <SeccionConceptosVentaCotizacion
      conceptosUSD={conceptosUSD}
      conceptosMXN={conceptosMXN}
      actualizarConceptoUSD={actualizar(setConceptosUSD)}
      actualizarConceptoMXN={actualizar(setConceptosMXN)}
      agregarConceptoUSD={() => {}}
      agregarConceptoMXN={() => {}}
      eliminarConceptoUSD={() => {}}
      eliminarConceptoMXN={() => {}}
      totalUSD={150}
      subtotalMXN={3000}
      ivaMXN={480}
      totalMXN={3480}
    />
  );
}

function teclearContinuo(el: HTMLInputElement | HTMLTextAreaElement, texto: string) {
  el.focus();
  let acumulado = "";
  for (const ch of texto) {
    acumulado += ch;
    fireEvent.change(el, { target: { value: acumulado } });
    expect(document.activeElement).toBe(el);
  }
}

describe("Claves estables al editar notas y proveedor", () => {
  it("ignora espacios de captura vacíos pero avisa si un concepto real carece de IVA", () => {
    const fila = { descripcion: "Empaque", unidad_medida: "E48", cantidad: 1, precio_unitario: 1500,
      moneda: "MXN", aplica_iva: false, tasa_iva_aplicada: 0, tipo_iva: "tasa_0", total: 1500 };
    const captura = (descripcion: string) => <SeccionConceptosVentaCotizacion
      conceptosUSD={[{ ...fila, moneda: "USD", descripcion, precio_unitario: 0, total: 0, tipo_iva: undefined }]}
      conceptosMXN={[fila]} actualizarConceptoUSD={vi.fn()} actualizarConceptoMXN={vi.fn()}
      agregarConceptoUSD={vi.fn()} agregarConceptoMXN={vi.fn()} eliminarConceptoUSD={vi.fn()} eliminarConceptoMXN={vi.fn()}
      totalUSD={0} subtotalMXN={1500} ivaMXN={0} totalMXN={1500} />;
    const { rerender } = render(captura("  "));
    expect(screen.getByText(/Ningún concepto causa IVA/)).toBeInTheDocument();
    rerender(captura("Flete"));
    expect(screen.getByText(/hay conceptos con tratamiento/)).toBeInTheDocument();
  });

  it("mantiene abierto el campo de notas y el foco al escribir múltiples letras en SeccionCostosInternosPLLocal", () => {
    render(<SeccionCostosConEstado iniciales={[filaSinId("Cargos Origen")]} />);

    fireEvent.click(screen.getByRole("button", { name: "Agregar notas" }));
    const textarea = screen.getByLabelText("Notas del concepto") as HTMLTextAreaElement;

    teclearContinuo(textarea, "Cargo portuario completo");

    expect(screen.getByLabelText("Notas del concepto")).toBe(textarea);
    expect(textarea.value).toBe("Cargo portuario completo");
  });

  it("mantiene el foco en Proveedor al escribir múltiples letras", () => {
    render(<SeccionCostosConEstado iniciales={[filaSinId("Cargos Origen")]} />);

    const inputProveedor = screen.getByLabelText("Proveedor") as HTMLInputElement;
    teclearContinuo(inputProveedor, "Mediterranean Shipping");

    expect(screen.getByLabelText("Proveedor")).toBe(inputProveedor);
    expect(inputProveedor.value).toBe("Mediterranean Shipping");
  });

  it("mantiene estables las notas en TablaCostosLocal usado de forma independiente y al borrar una fila vecina", () => {
    render(
      <SeccionCostosConEstado
        iniciales={[filaSinId("Flete Marítimo"), filaSinId("Cargos Origen")]}
      />,
    );

    const botonesNotas = screen.getAllByRole("button", { name: "Agregar notas" });
    fireEvent.click(botonesNotas[1]);
    const textarea = screen.getByLabelText("Notas del concepto") as HTMLTextAreaElement;
    teclearContinuo(textarea, "Notas segunda fila");

    // Borrar la primera fila no debe desmontar ni cerrar las notas de la segunda.
    const botonesEliminar = screen.getAllByRole("button", { name: "Eliminar concepto" });
    fireEvent.click(botonesEliminar[0]);

    expect(screen.getByLabelText("Notas del concepto")).toBe(textarea);
    expect(textarea.value).toBe("Notas segunda fila");
  });

  it("mantiene abierto el campo de notas en TablaCostosLocal standalone", () => {
    render(<TablaStandaloneConEstado />);

    fireEvent.click(screen.getByRole("button", { name: "Agregar notas" }));
    const textarea = screen.getByLabelText("Notas del concepto") as HTMLTextAreaElement;
    teclearContinuo(textarea, "Standalone OK");

    expect(screen.getByLabelText("Notas del concepto")).toBe(textarea);
    expect(textarea.value).toBe("Standalone OK");
  });

  it("mantiene abiertas las notas al escribir en Conceptos en USD y MXN del paso de venta", () => {
    render(<VentasConEstado />);

    const botones = screen.getAllByRole("button", { name: "Agregar notas" });
    fireEvent.click(botones[0]);
    const notasUsd = screen.getAllByLabelText("Notas del concepto")[0] as HTMLTextAreaElement;
    teclearContinuo(notasUsd, "Nota venta USD");
    expect(notasUsd.value).toBe("Nota venta USD");

    fireEvent.click(botones[1]);
    const textareas = screen.getAllByLabelText("Notas del concepto");
    const notasMxn = textareas[1] as HTMLTextAreaElement;
    teclearContinuo(notasMxn, "Nota venta MXN");
    expect(notasMxn.value).toBe("Nota venta MXN");
  });
});
