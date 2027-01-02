import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { bandeja, type Apunte, type Linea } from "../../domain/evidencia";
import { DistribuirEvidencia } from "../DistribuirEvidencia";

const fecha = "2026-08-26";
const primera = "2026-08-21";
const linea: Linea = {
  fecha, id: "orden", concepto: "Orden de pago", referencia: "SWIFT-26", importe: -40629,
  saldo: null, archivo: "banco.pdf", ocurrencia: 1, revision: null, vinculos: [],
};
function pago(id: string, importe: number, dia = fecha, aplicado = 0): Apunte {
  return { fecha: dia, id, concepto: "Pago prov. " + id + " — Proveedor QA", referencia: "",
    importe: -importe, aplicado, version: "1", versionSaldo: "v" };
}
function montar(movimientos: Apunte[], orden = linea, aclaracion = false) {
  const enviar = vi.fn();
  const datos = { moneda: "USD", cierre: null, filas: [orden], movimientos };
  render(<DistribuirEvidencia linea={orden} datos={datos} enviar={enviar} detalle="Soporte" irANota={vi.fn()}
    aclaracion={aclaracion} captura={<button>Crear cargo</button>} />);
  return enviar;
}
const boton = (name: RegExp) => screen.getByRole("button", { name });
const click = (name: RegExp) => fireEvent.click(boton(name));
const buscar = (value: string) => fireEvent.change(screen.getByRole("searchbox"), { target: { value } });

it.each([true, false])("identifica el REP en el auxiliar y sólo admite cruzarlo si está aplicado (%s)", aplicado => {
  const l = { ...linea, importe: 63220 };
  const repAgrupado = aplicado ? { estado: "aplicado", folio: "P241" } as const : { estado: "reservado", folio: null } as const;
  const apunte = { ...pago("P241", -63220), tipoRegistro: "rep_agrupado", repAgrupado, elegible: aplicado };
  const datos = { filas: [l], moneda: "MXN", cierre: null, movimientos: [apunte] };
  render(<DistribuirEvidencia linea={l} datos={datos} enviar={vi.fn()} detalle="Soporte" irANota={vi.fn()}
    revisarCobro={vi.fn()} aclaracion={false} captura={<button>Crear cobro</button>} />);
  expect(screen.getByText(aplicado ? "Cobrado · REP P241" : "REP agrupado por confirmar")).toBeVisible();
  expect(screen.queryByRole("button", { name: /Crear cobro|ERP anterior/ })).toBeNull();
  expect(!!screen.queryByRole("spinbutton")).toBe(aplicado);
});

it("un reintegro ya vinculado queda fuera del reparto y evita capturar otro cobro", () => {
  const l = { ...linea, importe: 63000 };
  const apunte = { ...pago("Evergreen", -63000, fecha, 63000), reintegroConciliado: true };
  const datos = bandeja.parse({ filas: [l], moneda: "MXN", cierre: null, movimientos: [apunte] });
  render(<DistribuirEvidencia linea={l} datos={datos} enviar={vi.fn()} detalle="Soporte" irANota={vi.fn()}
    revisarCobro={vi.fn()} aclaracion={false} captura={<button>Crear cobro</button>} />);
  expect(screen.getByText("Reintegro conciliado")).toBeVisible();
  expect(screen.queryByRole("button", { name: /Crear cobro|ERP anterior/ })).toBeNull();
  expect(screen.queryByRole("spinbutton")).toBeNull();
});

it("oculta otras fechas al entrar y mantiene los importes al contraer la lista", () => {
  const enviar = montar(Array.from({ length: 22 }, (_, i) => pago("DOC-" + i, i + 1, primera)));
  expect(screen.getByText("0 de 22 apuntes")).toBeVisible();
  expect(screen.queryByRole("spinbutton")).toBeNull();
  click(/Ver otras fechas \(22\)/);
  expect(screen.getAllByRole("spinbutton")).toHaveLength(22);
  click(/Aplicar USD 22.00/);
  click(/Ocultar otros apuntes/);
  expect(screen.getByText(/Con importe fuera del filtro: 1/)).toBeVisible();
  click(/Sólo elegidos/);
  expect(screen.getByRole("spinbutton")).toHaveValue(22);
  expect(enviar).not.toHaveBeenCalled();
});

it("explica el motivo y las referencias de un abono ignorado sin sugerir un segundo apunte", () => {
  const abono: Apunte = { ...pago("A", 100), importe: 100, estadoConciliacion: "Ignorado",
    referencia: "01", motivoIgnorar: "Pendiente de comprobar" };
  const enviar = montar([abono], { ...linea, importe: 100 });
  click(/Ignorado · Revisar motivo/);
  expect(screen.getByText("Ya incluido en el saldo del auxiliar")).toBeVisible();
  expect(screen.getByText("Referencia del banco · SWIFT-26")).toBeVisible();
  expect(screen.getByText("Referencia del auxiliar · 01")).toBeVisible();
  expect(screen.queryByText("Crear cargo")).toBeNull();
  expect(enviar).not.toHaveBeenCalled();
});

it("tampoco sugiere crear un abono si la coincidencia ya se aplicó", () => {
  montar([{ ...pago("A", 100, fecha, 100), importe: 100 }], { ...linea, importe: 100 });
  expect(screen.queryByText("Crear cargo")).toBeNull();
});

it("filtra por fecha y folio, encuentra los dos empates del otro día y no cambia las partidas", () => {
  const enviar = montar([
    pago("DOC-A", 5811), pago("DOC-B", 5648), pago("DOC-C", 12411), pago("DOC-D", 5953), pago("DOC-E", 5353),
    pago("OTRA-1", 5453, primera), pago("OTRA-2", 5453, primera), pago("OTRA-3", 15453, primera),
  ]);
  expect(screen.getByText(/Ref. SWIFT-26/)).toBeVisible();
  click(/Misma fecha/);
  expect(screen.getByText("5 de 8 apuntes")).toBeVisible();
  buscar("proveedor QA DOC-A");
  expect(screen.getAllByRole("spinbutton")).toHaveLength(1);
  click(/Aplicar USD 5,811/);
  buscar("");
  for (const importe of ["5,648", "12,411", "5,953", "5,353"]) click(new RegExp("Aplicar USD " + importe));
  expect(screen.getByText("5 elegidos · USD 35,176.00")).toBeVisible();
  expect(screen.getByText("Por aplicar USD 5,453.00")).toBeVisible();
  click(/Buscar por saldo/);
  expect(screen.getByText(/Con importe fuera del filtro: 5/)).toBeVisible();
  expect(screen.getByRole("searchbox")).toHaveValue("5,453.00");
  expect(screen.getAllByText("Otra fecha")).toHaveLength(2);
  expect(screen.getAllByText("Importe repetido")).toHaveLength(2);
  for (const sufijo of ["1", "2"]) expect(boton(new RegExp("Aplicar .*OTRA-" + sufijo))).toBeEnabled();
  for (const input of screen.getAllByRole("spinbutton")) expect(input).toHaveValue(null);
  expect(screen.queryByText("Crear cargo")).toBeNull();
  click(/Quitar filtros/);
  click(/Sólo elegidos/);
  expect(screen.getAllByRole("spinbutton")).toHaveLength(5);
  expect(enviar).not.toHaveBeenCalled();
  click(/Confirmar distribución parcial de USD 35,176/);
  expect(enviar).toHaveBeenCalledWith("confirmar", { modo: "remesa", partidas: ["A","B","C","D","E"].map(s =>
    expect.objectContaining({ movimiento: "DOC-" + s, versionSaldo: "v", linea: "orden" })) });
});

it("al buscar por saldo identifica un pago ya elegido sin duplicarlo ni crear un apunte", () => {
  const orden = { ...linea, fecha: primera, importe: -60435 };
  const pagos = [5453, 5453, 12211, 5353, 6553, 6553, 6403, 6053].map((importe, i) => pago("QA-" + i, importe, primera));
  const enviar = montar(pagos, orden);
  for (const campo of screen.getAllByRole("spinbutton")) {
    fireEvent.change(campo, { target: { value: campo.getAttribute("max") } });
  }
  expect(screen.getByText("8 elegidos · USD 54,032.00")).toBeVisible();
  expect(screen.getByText("Por aplicar USD 6,403.00")).toBeVisible();
  expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "89.4");
  click(/Buscar por saldo/);
  expect(screen.getByText("Ya elegido")).toBeVisible();
  expect(boton(/Aplicar USD 6,403/)).toBeDisabled();
  click(/Quitar Pago prov. QA-6/);
  expect(screen.getByText("Por aplicar USD 12,806.00")).toBeVisible();
  buscar("sin-coincidencias");
  expect(screen.getByText(/Sin coincidencias/)).toBeVisible();
  expect(enviar).not.toHaveBeenCalled();
});

it("respeta el saldo libre del auxiliar y los vínculos previos con centavos", () => {
  montar([pago("XA", 50, fecha, 10.25), pago("XB", 25.25)], {
    ...linea, importe: -100, vinculos: [{ movimiento: "otro", importe: 35, id: "v", motivo: "Evidencia" }],
  });
  expect(screen.getByText("Ya vinculado USD 35.00")).toBeVisible();
  buscar("39.75");
  click(/Aplicar USD 39.75/);
  click(/Buscar por saldo/);
  click(/Aplicar USD 25.25/);
  expect(boton(/Confirmar distribución completa de USD 65.00/)).toBeEnabled();
  expect(boton(/Buscar por saldo/)).toBeDisabled();
});

it("conserva los bloqueos por aclaración y saldo inválido aunque se filtre la fila", () => {
  const enviar = montar([pago("X", 60)], linea, true);
  click(/Aplicar USD 60/);
  expect(boton(/Confirmar distribución parcial/)).toBeDisabled();
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "60.01" } });
  expect(screen.getByRole("spinbutton")).toHaveAttribute("aria-invalid", "true");
  buscar("inexistente");
  expect(screen.getByRole("alert")).toHaveTextContent("Revisa los importes");
  expect(boton(/Confirmar distribución parcial/)).toBeDisabled();
  expect(enviar).not.toHaveBeenCalled();
});

it("usa el ID completo si coinciden los prefijos y distingue referencias reales de ausentes", () => {
  const abono = { ...pago("aaaaaaaa-01", 250), importe: 250, concepto: "Depósito" };
  montar([abono, { ...abono, id: "aaaaaaaa-02", referencia: "BBB" }], { ...linea, importe: 250 });
  expect(boton(/Aplicar .*Apunte aaaaaaaa-01/)).toBeEnabled();
  expect(boton(/Aplicar .*Apunte aaaaaaaa-02/)).toBeEnabled();
  expect(screen.getByText(/Referencia distinta. Comprueba el ordenante/)).toBeVisible();
  expect(screen.getByText(/no tiene referencia bancaria/)).toBeVisible();
});
