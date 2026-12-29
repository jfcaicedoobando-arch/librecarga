import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import { revokeAuthOperations } from "@/lib/auth/authOperationScope";
import type { EstadoPdf } from "../../services/estadoPdf";
import { periodoPdf, type LecturaPdf } from "../../domain/estadoPdf";
import { PanelEstadoPdf } from "../PanelEstadoPdf";

const api = vi.hoisted(() => ({
  guardarOriginalPdf: vi.fn(), listarEstadosPdf: vi.fn(), guardarLecturaPdf: vi.fn(),
  revisarEnServidor: vi.fn(), consultarHistorialPdf: vi.fn(),
  reenviarEstadoPdf: vi.fn(), descargarOriginalPdf: vi.fn(), leerEstadoPdf: vi.fn(),
}));
vi.mock("../../services/estadoPdf", () => ({ ...api, ErrorEstadoPdf: class extends Error {} }));
vi.mock("../../services/lecturaPdf", () => ({ ...api, ErrorLecturaPdf: class extends Error {} }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifyError: vi.fn() }));
vi.mock("@/lib/downloadBlob", () => ({ descargarBlob: vi.fn() }));
import { descargarBlob } from "@/lib/downloadBlob";

const cuenta = { id: "cuenta", organization_id: "org", banco: "BBVA", numero_cuenta: "77776543", moneda: "MXN" };
const periodo = periodoPdf("2026-03");
const original: EstadoPdf = {
  ...periodo, id: crypto.randomUUID(), currency: "MXN", status: "received", deliveredVersion: 0, version: 1,
  support: "sha256:" + "1".repeat(64), lectura: null,
};
const lectura: LecturaPdf = {
  ...periodo, status: "review", bank: "BBVA", currency: "MXN", accountLast4: "6543", pages: 2, readPages: [1, 2],
  opening: 100, closing: 20, credits: 0, debits: 80, debitCount: 1, creditCount: 0,
  lines: [{ id: crypto.randomUUID(), date: periodo.from, amount: -80, page: 2, description: "Salida", reference: "A" }],
};

let estado: EstadoPdf | null;
beforeEach(() => {
  vi.resetAllMocks();
  estado = null;
  api.listarEstadosPdf.mockImplementation(async () => estado ? [estado] : []);
  api.guardarOriginalPdf.mockImplementation(async () => estado ??= original);
  api.leerEstadoPdf.mockResolvedValue(lectura);
  api.revisarEnServidor.mockResolvedValue({ resultado: "coincidencia", firma: "f".repeat(64) });
  api.guardarLecturaPdf.mockImplementation(async (_cuenta, _id, version, datos) => {
    estado = { ...original, version: version + 1, status: datos.status, lectura: datos, deliveredVersion: 1 };
    return estado;
  });
  api.reenviarEstadoPdf.mockImplementation(async () => estado = { ...original, deliveredVersion: 1 });
});

it("comparte solo el cierre comprobado sin otra descarga y lo descarta si falla la actualización", async () => {
  estado = { ...original, status: "verified", version: 3, deliveredVersion: 3, lectura: { ...lectura, status: "verified" } };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onCierre = vi.fn();
  render(<QueryClientProvider client={client}>
    <PanelEstadoPdf cuenta={cuenta} mes="2026-03" onCierre={onCierre} />
  </QueryClientProvider>);
  await waitFor(() => expect(onCierre).toHaveBeenLastCalledWith({ fecha: "2026-03-31", saldo: 20, lineas: 1 }));
  expect(api.listarEstadosPdf).toHaveBeenCalledTimes(1);
  api.listarEstadosPdf.mockRejectedValueOnce(new Error("Sin acceso"));
  click("Actualizar lista");
  await screen.findByText(/No se pudo consultar la lista/);
  expect(onCierre).toHaveBeenLastCalledWith(undefined);
});

function mostrar(banco = cuenta.banco) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}><PanelEstadoPdf cuenta={{ ...cuenta, banco }} mes="2026-03" /></QueryClientProvider>);
}

const boton = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(boton(name));
it("distingue acuse de retiro y recepción de original, sin reabrir lecturas retiradas", async () => {
  estado = { ...original, status: "withdrawn", version: 2, withdrawalReason: "Periodo equivocado", reason: "LC_SUSPENDED" };
  mostrar();
  expect(await screen.findByText("Retiro pendiente de acuse de LibrePaq")).toBeVisible();
  expect(screen.getByText(/Periodo equivocado/)).toBeVisible();
  expect(screen.getByRole("alert")).toHaveTextContent(/autorizado/);
  expect(screen.queryByRole("button", { name: "Capturar manualmente" })).toBeNull();
  estado = { ...estado, deliveredVersion: 2, reason: null };
  click("Actualizar lista");
  expect(await screen.findByText("Retiro confirmado por LibrePaq · versión 2")).toBeVisible();
  expect(screen.queryByText(/recibid[oa] por LibrePaq/)).toBeNull();
  expect(boton("Descargar PDF original")).toBeEnabled();
});

async function archivoValido() {
  const doc = await PDFDocument.create();
  doc.addPage().drawRectangle({ width: 30, height: 20 });
  doc.addPage().drawText("BBVA 6543 MXN marzo 2026.");
  return new File([Uint8Array.from(await doc.save())], "prueba.pdf", { type: "application/pdf" });
}

const cargar = async () => {
  await waitFor(() => expect(screen.getByLabelText(/Seleccionar PDF/)).toBeEnabled());
  const input = screen.getByLabelText(/Seleccionar PDF/);
  const archivo = await archivoValido();
  fireEvent.change(input, { target: { files: [archivo] } });
  expect(boton("Guardar y compartir PDF")).toBeDisabled();
  fireEvent.click(await screen.findByRole("checkbox", { name: /Verifiqué en el PDF/ }));
  click("Guardar y compartir PDF");
  return archivo;
};

it("detiene la confirmación si el servidor requiere una excepción y revalida el motivo editado", async () => {
  estado = { ...original, version: 2, status: "review", lectura };
  const firma = "a".repeat(64);
  api.revisarEnServidor.mockResolvedValueOnce({ resultado: "parcial", firma, modeloReportado: false });
  mostrar();
  fireEvent.click(await screen.findByRole("button", { name: "Revisar lectura" }));
  fireEvent.click(screen.getByLabelText(/Cotejé los saldos/));
  click("Comprobar cifras");
  const motivo = await screen.findByLabelText("Motivo de la revisión");
  const autorizar = screen.getByLabelText(/Autorizo esta excepción/);
  expect(autorizar).toBeDisabled();
  expect(screen.getByText(/Falta la identificación del modelo/)).toBeVisible();
  expect(api.guardarLecturaPdf).not.toHaveBeenCalled();
  fireEvent.change(motivo, { target: { value: "Primera revisión visual" } });
  fireEvent.click(autorizar);
  expect(boton("Confirmar con excepción")).toBeEnabled();
  fireEvent.change(motivo, { target: { value: "Cuota comprobada en la página 2" } });
  expect(autorizar).not.toBeChecked();
  expect(boton("Confirmar con excepción")).toBeDisabled();
  fireEvent.click(autorizar);
  click("Confirmar con excepción");
  await waitFor(() => expect(api.guardarLecturaPdf).toHaveBeenCalledOnce());
  expect(api.guardarLecturaPdf.mock.calls[0][4]).toEqual({
    origen: "manual", decision: { firma, confirmo: true, acepto: true, motivo: "Cuota comprobada en la página 2" },
  });
});

it("guarda y comparte una vez antes de leer, deja la comprobación al operador y separa el acuse", async () => {
  mostrar();
  expect(screen.getByText(/envíos contables en pausa/)).toBeInTheDocument();
  expect(screen.getByText(/aún no haya asignado un auxiliar/)).toBeVisible();
  expect(screen.getByText(/no concilia movimientos ni genera pólizas/)).toBeVisible();
  expect(screen.queryByText(/77776543/)).not.toBeInTheDocument();
  const archivo = await cargar();
  await screen.findByText(/Revisión del PDF/);
  expect(api.guardarOriginalPdf).toHaveBeenCalledWith("cuenta", archivo, periodo.from, periodo.to);
  expect(api.guardarOriginalPdf.mock.invocationCallOrder[0]).toBeLessThan(api.leerEstadoPdf.mock.invocationCallOrder[0]);
  expect(api.leerEstadoPdf).toHaveBeenCalledWith(cuenta, original.id);
  expect(api.guardarLecturaPdf).toHaveBeenCalledWith("cuenta", original.id, 1, lectura, "ia");
  expect(screen.getByText("PDF original recibido por LibrePaq · versión 1")).toBeInTheDocument();
  expect(screen.getByText("Entrega de la versión 2 pendiente.")).toBeInTheDocument();
  expect(boton("Comprobar cifras")).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox"));
  expect(boton("Comprobar cifras")).toBeEnabled();
  fireEvent.change(screen.getByLabelText("Importe"), { target: { value: "-88" } });
  expect(screen.getByRole("checkbox")).not.toBeChecked();
  expect(boton("Comprobar cifras")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Importe"), { target: { value: "-80" } });
  fireEvent.click(screen.getByRole("checkbox"));
  click("Comprobar cifras");
  await screen.findByText(/Cifras comprobadas. Revisa las propuestas/);
  expect(api.guardarLecturaPdf).toHaveBeenLastCalledWith("cuenta", original.id, 2, { ...lectura, status: "verified" },
    { origen: "manual", decision: { firma: "f".repeat(64), confirmo: true } });
  expect(api.guardarOriginalPdf).toHaveBeenCalledTimes(1);
});

it("permite descargar, reintentar entrega y lectura sin volver a subir si falla la IA", async () => {
  api.leerEstadoPdf.mockRejectedValueOnce(new Error("respuesta privada"));
  const pdf = new Blob(["sintético"]);
  api.descargarOriginalPdf.mockResolvedValue(pdf);
  mostrar();
  await cargar();
  await screen.findByText(/PDF guardado. .*manualmente/);
  expect(screen.queryByText(/respuesta privada/)).not.toBeInTheDocument();
  expect(api.guardarLecturaPdf).not.toHaveBeenCalled();
  click("Descargar PDF original");
  await waitFor(() => expect(descargarBlob).toHaveBeenCalledWith(pdf, "Estado-2026-03-MXN.pdf"));
  await waitFor(() => expect(boton("Reintentar entrega")).toBeEnabled());
  click("Reintentar entrega");
  await screen.findByText("PDF original recibido por LibrePaq · versión 1");
  click("Reintentar lectura");
  await screen.findByText(/Revisión del PDF/);
  expect(api.guardarOriginalPdf).toHaveBeenCalledTimes(1);
  expect(api.leerEstadoPdf).toHaveBeenCalledTimes(2);
});

it("Tesorería distingue el acuse de la lectura verificada de la conciliación y la póliza", async () => {
  estado = { ...original, status: "verified", version: 3, deliveredVersion: 2, lectura: { ...lectura, status: "verified" } };
  mostrar();
  expect(await screen.findByText("Lectura del PDF recibida por LibrePaq · versión 2")).toBeVisible();
  expect(screen.getByText("Entrega de la versión 3 pendiente.")).toBeVisible();
  expect(screen.getByText(/Este acuse confirma la recepción/)).toHaveTextContent(/conciliación y las pólizas por separado/);
  estado = { ...estado, deliveredVersion: 3 };
  click("Actualizar lista");
  const acuse = await screen.findByText("Lectura del PDF recibida por LibrePaq · versión 3");
  expect(acuse).not.toBeVisible();
  fireEvent.click(screen.getByText(/Recibido en LibrePaq · Ver acuse/));
  expect(acuse).toBeVisible();
  expect(screen.queryByText(/Entrega de la versión|movimientos conciliados|póliza registrada/i)).toBeNull();
  expect(screen.queryByRole("button", { name: "Reintentar entrega" })).toBeNull();
  expect(api.reenviarEstadoPdf).not.toHaveBeenCalled();
  expect(api.guardarOriginalPdf).not.toHaveBeenCalled();
  expect(boton("Descargar PDF original")).toBeVisible();
  expect(screen.getByText(/proveedor de IA puede conservar el documento/)).not.toBeVisible();
  fireEvent.click(screen.getByText("Cargar otro PDF"));
  expect(screen.getByText(/proveedor de IA puede conservar el documento/)).toBeVisible();
  expect(boton("Guardar y compartir PDF")).toBeDisabled();
});

it("conserva la lectura sin acuse del despacho y permite reintentar sólo la entrega pendiente", async () => {
  api.guardarLecturaPdf.mockImplementationOnce(async () => estado = {
    ...original, version: 2, status: "review", lectura, reason: "LC_BANK_RECEIPT",
  });
  mostrar();
  await cargar();
  await screen.findByText(/Revisión del PDF/);
  expect(screen.getByText("Original privado guardado en LibreCarga.")).toBeVisible();
  expect(screen.getByText(/Entrega a LibrePaq pendiente de acuse/)).toBeVisible();
  expect(screen.getByText(/No se pudo validar el acuse/)).toBeVisible();
  expect(screen.queryByText(/Este acuse confirma la recepción/)).toBeNull();
  api.reenviarEstadoPdf.mockImplementationOnce(async () => estado = {
    ...original, version: 2, deliveredVersion: 2, status: "review", lectura,
  });
  click("Reintentar entrega");
  expect(await screen.findByText(/Lectura del PDF recibida por LibrePaq · versión 2/)).toBeVisible();
  expect(api.reenviarEstadoPdf).toHaveBeenCalledWith(cuenta.id, original.id);
  expect(api.guardarOriginalPdf).toHaveBeenCalledTimes(1);
  expect(api.leerEstadoPdf).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("button", { name: "Reintentar entrega" })).toBeNull();
});

it("permite corregir y guardar manualmente un borrador incompleto sin habilitar comprobación", async () => {
  estado = { ...original, reason: "LC_BANK_ACCOUNT" };
  mostrar();
  await screen.findByText(/Pide al despacho revisar la cuenta/);
  click("Capturar manualmente");
  click("Agregar movimiento");
  fireEvent.change(screen.getByLabelText("Descripción"), { target: { value: "Entrada identificada" } });
  expect(boton("Comprobar cifras")).toBeDisabled();
  click("Guardar borrador");
  await screen.findByText(/Correcciones guardadas/);
  expect(estado?.lectura?.lines[0].description).toBe("Entrada identificada");
  expect(estado?.status).toBe("review");
  expect(api.leerEstadoPdf).not.toHaveBeenCalled();
});

it("protege correcciones humanas al volver a cargar un original conocido", async () => {
  estado = { ...original, version: 3, status: "review", lectura };
  mostrar();
  await cargar();
  await screen.findByText(/Se conservó sin cambios/);
  expect(api.leerEstadoPdf).not.toHaveBeenCalled();
  expect(api.guardarLecturaPdf).not.toHaveBeenCalled();
});

it("advierte de las páginas omitidas y conserva las ediciones al cambiar de versión", async () => {
  estado = { ...original, version: 2, status: "review", lectura: { ...lectura, readPages: [2] } };
  mostrar();
  fireEvent.click(await screen.findByRole("button", { name: "Revisar lectura" }));
  expect(screen.getByText(/Páginas por revisar · 1/)).toBeInTheDocument();
  expect(screen.getByRole("checkbox")).toBeDisabled();
  click("Ya cotejé todas las páginas con el PDF");
  fireEvent.change(screen.getByLabelText("Descripción"), { target: { value: "Mi cambio" } });
  fireEvent.click(screen.getByRole("checkbox"));
  expect(boton("Comprobar cifras")).toBeEnabled();
  estado = { ...estado, version: 3 };
  click("Actualizar lista");
  await screen.findByText(/La versión cambió/);
  expect(screen.getByLabelText("Descripción")).toHaveValue("Mi cambio");
  expect(boton("Comprobar cifras")).toBeDisabled();
  expect(boton("Guardar borrador")).toBeDisabled();
});

it("BASE sin movimientos exige cotejar los conteos ausentes y conserva un estado comprobado en ceros", async () => {
  const vacia: LecturaPdf = {
    ...lectura, bank: "BASE", opening: 2, closing: 2, credits: 0, debits: 0,
    debitCount: null, creditCount: null, lines: [],
  };
  estado = { ...original, version: 2, status: "review", lectura: vacia };
  mostrar("Banco BASE");
  fireEvent.click(await screen.findByRole("button", { name: "Revisar lectura" }));
  expect(screen.getByText(/comisión cobrada menos el descuento/)).toBeVisible();
  expect(screen.getByRole("checkbox")).toBeDisabled();
  expect(screen.getByLabelText("Número de cargos")).toHaveValue(null);
  fireEvent.change(screen.getByLabelText("Número de cargos"), { target: { value: "0" } });
  expect(screen.getByRole("checkbox")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Número de abonos"), { target: { value: "0" } });
  fireEvent.click(screen.getByRole("checkbox"));
  click("Comprobar cifras");
  await screen.findByText(/Cifras comprobadas · sin movimientos/);
  expect(api.guardarLecturaPdf).toHaveBeenCalledWith("cuenta", original.id, 2,
    { ...vacia, creditCount: 0, debitCount: 0, status: "verified" },
    { origen: "manual", decision: { firma: "f".repeat(64), confirmo: true } });
  expect(api.leerEstadoPdf).not.toHaveBeenCalled();
});

it("permite corregir las páginas de un borrador manual y muestra cómo resolver un destino atrasado", async () => {
  estado = { ...original, version: 2, status: "review", lectura, pagesDetected: null, reason: "LC_BANK_UPGRADE" };
  mostrar();
  await screen.findByText(/despacho necesita actualizar LibrePaq/);
  click("Revisar lectura");
  const paginas = screen.getByLabelText("Páginas del PDF");
  expect(paginas).not.toHaveAttribute("readonly");
  fireEvent.change(paginas, { target: { value: "3" } });
  expect(screen.getByText(/Páginas por revisar · 1, 2, 3/)).toBeInTheDocument();
  expect(screen.getByRole("checkbox")).toBeDisabled();
});

it("restaura las páginas detectadas por el lector y exige cotejar nuevamente un borrador inconsistente", async () => {
  estado = { ...original, version: 4, status: "review", lectura, pagesDetected: 4 };
  mostrar();
  fireEvent.click(await screen.findByRole("button", { name: "Revisar lectura" }));
  expect(screen.getByLabelText("Páginas del PDF")).toHaveValue(4);
  expect(screen.getByLabelText("Páginas del PDF")).toHaveAttribute("readonly");
  expect(screen.getByText(/Páginas por revisar · 1, 2, 3, 4/)).toBeInTheDocument();
  expect(screen.getByRole("checkbox")).toBeDisabled();
});

const cambiar = (etiqueta: string, value: string) =>
  fireEvent.change(screen.getByLabelText(etiqueta), {
    target: {
      value: /^\d{4}-\d{2}-\d{2}$/.test(value)
        ? `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}`
        : value,
    },
  });

const seleccionar = async (etiqueta: string, opcion: string) => {
  fireEvent.keyDown(screen.getByLabelText(etiqueta), { key: "ArrowDown" });
  fireEvent.keyDown(await screen.findByRole("option", { name: opcion }), { key: "Enter" });
};

it("restringe la lectura a los bancos disponibles antes de consultar o cargar documentos", () => {
  mostrar("Otro banco");
  expect(screen.getByText(/Admite BBVA y Banco BASE/)).toBeVisible();
  expect(screen.queryByLabelText(/Seleccionar PDF/)).toBeNull();
  expect(api.listarEstadosPdf).not.toHaveBeenCalled();
});

it("exige un periodo ordenado, admite un corte parcial y permite salir sin guardar una lectura", async () => {
  mostrar();
  await waitFor(() => expect(screen.getByLabelText("Inicio del periodo")).toBeEnabled());
  cambiar("Inicio del periodo", "2026-03-15");
  cambiar("Fin del periodo", "2026-03-01");
  expect(boton("Guardar y compartir PDF")).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent(/orden cronológico/);
  cambiar("Fin del periodo", "2026-03-29");
  const archivo = await cargar();
  await screen.findByText(/Revisión del PDF/);
  expect(api.guardarOriginalPdf).toHaveBeenCalledWith("cuenta", archivo, "2026-03-15", "2026-03-29");
  click("Cerrar sin guardar");
  expect(screen.queryByText(/Revisión del PDF/)).toBeNull();
  expect(api.guardarLecturaPdf).toHaveBeenCalledTimes(1);
});

it("coteja banco, cuenta, moneda, periodo y ubicación de una fila antes de aceptar la captura manual", async () => {
  estado = original;
  mostrar();
  fireEvent.click(await screen.findByRole("button", { name: "Capturar manualmente" }));
  await seleccionar("Banco", "Banco BASE");
  await seleccionar("Moneda", "USD");
  cambiar("Últimos 4 dígitos", "0000");
  cambiar("Inicio del estado", "2026-03-02");
  cambiar("Fin del estado", periodo.to);
  expect(screen.getByText(/Verifica el banco/)).toBeVisible();
  expect(screen.getByText(/La moneda debe coincidir/)).toBeVisible();
  expect(screen.getByText(/Comprueba que el periodo/)).toBeVisible();
  await seleccionar("Banco", "BBVA");
  await seleccionar("Moneda", "MXN");
  cambiar("Últimos 4 dígitos", "6543");
  cambiar("Inicio del estado", periodo.from);
  cambiar("Páginas del PDF", "2");
  click("Ya cotejé todas las páginas con el PDF");
  click("Agregar movimiento");
  cambiar("Página", "2");
  cambiar("Fecha", "2026-03-08");
  cambiar("Fecha de liquidación", "2026-03-09");
  cambiar("Referencia", "QA-03");
  cambiar("Descripción", "Orden bancaria");
  cambiar("Importe", "-80");
  expect(screen.queryByText(/Verifica el banco|La moneda debe coincidir|Comprueba que el periodo/)).toBeNull();
  expect(boton("Comprobar cifras")).toBeDisabled();
  click("Guardar borrador");
  await screen.findByText(/Correcciones guardadas/);
  expect(api.guardarLecturaPdf.mock.calls[0][3]).toMatchObject({
    ...periodo, bank: "BBVA", currency: "MXN", accountLast4: "6543", status: "review",
    lines: [{ page: 2, date: "2026-03-08", settlementDate: "2026-03-09", reference: "QA-03", amount: -80 }],
  });
});

it("al quitar la fila 21 vuelve a las primeras 20 y conserva su orden", async () => {
  const lines = Array.from({ length: 21 }, (_, i) => ({
    ...lectura.lines[0], id: crypto.randomUUID(), reference: "QA-" + (i + 1),
  }));
  estado = { ...original, version: 2, status: "review", lectura: { ...lectura, lines } };
  mostrar();
  fireEvent.click(await screen.findByRole("button", { name: "Revisar lectura" }));
  expect(boton("Anterior")).toBeDisabled();
  click("Siguiente");
  expect(screen.getByLabelText("Referencia")).toHaveValue("QA-21");
  expect(boton("Siguiente")).toBeDisabled();
  click("Anterior");
  expect(screen.getByText("Filas 1 a 20")).toBeInTheDocument();
  click("Siguiente");
  click("Quitar fila 21");
  click("Quitar movimiento");
  expect(screen.queryByText("Siguiente")).toBeNull();
  expect(screen.getByText("Movimientos (20)")).toBeInTheDocument();
  click("Guardar borrador");
  await screen.findByText(/Correcciones guardadas/);
  expect(api.guardarLecturaPdf.mock.calls[0][3].lines).toEqual(lines.slice(0, 20));
});

it("revalida la selección al cambiar de fechas o reemplazar el archivo y frena archivos ilegibles", async () => {
  mostrar();
  const elegir = screen.getByLabelText(/Seleccionar PDF/);
  await waitFor(() => expect(elegir).toBeEnabled());
  const archivo = await archivoValido();
  fireEvent.change(elegir, { target: { files: [archivo] } });
  const cotejo = await screen.findByRole("checkbox", { name: /Verifiqué en el PDF/ });
  expect(cotejo).toHaveAccessibleName(/BBVA.*6543.*MXN.*2026-03-01.*2026-03-31.*2 páginas/);
  fireEvent.click(cotejo);
  expect(boton("Guardar y compartir PDF")).toBeEnabled();
  cambiar("Fin del periodo", "2026-03-20");
  expect(cotejo).not.toBeChecked();
  expect(boton("Guardar y compartir PDF")).toBeDisabled();
  fireEvent.change(elegir, { target: { files: [new File(["%PDF-sin fin"], "mal.pdf")] } });
  await screen.findByText(/incompleto o dañado/);
  expect(boton("Guardar y compartir PDF")).toBeDisabled();
  expect(api.guardarOriginalPdf).not.toHaveBeenCalled();
});

it("oculta una lectura y su editor al perder acceso en la actualización", async () => {
  estado = { ...original, status: "review", lectura };
  mostrar();
  fireEvent.click(await screen.findByRole("button", { name: "Revisar lectura" }));
  expect(screen.getByDisplayValue("Salida")).toBeInTheDocument();
  api.listarEstadosPdf.mockRejectedValueOnce(new Error("Permiso retirado"));
  click("Actualizar lista");
  await screen.findByText(/No se pudo consultar la lista/);
  expect(screen.queryByDisplayValue("Salida")).toBeNull();
  expect(screen.queryByText("Descargar PDF original")).toBeNull();
  expect(screen.getByLabelText(/Seleccionar PDF/)).toBeDisabled();
});

it("al regresar retoma una lectura interrumpida una vez sin subir el original", async () => {
  estado = original;
  const key = "lc:pdf:lectura:" + original.id;
  localStorage.setItem(key, String(Date.now()));
  mostrar();
  await screen.findByText(/Lectura lista para revisar/);
  expect(api.leerEstadoPdf).toHaveBeenCalledOnce();
  expect(api.guardarOriginalPdf).not.toHaveBeenCalled();
  expect(api.guardarLecturaPdf).toHaveBeenCalledOnce();
  expect(localStorage.getItem(key)).toBeNull();
});

it("descarta una lectura y una descarga tardías después de cambiar la sesión", async () => {
  estado = original;
  let resolver!: (valor: LecturaPdf) => void;
  api.leerEstadoPdf.mockReturnValueOnce(new Promise<LecturaPdf>((resolve) => { resolver = resolve; }));
  const vista = mostrar();
  fireEvent.click(await screen.findByRole("button", { name: "Reintentar lectura" }));
  await waitFor(() => expect(api.leerEstadoPdf).toHaveBeenCalledOnce());
  revokeAuthOperations();
  await act(async () => resolver(lectura));
  expect(api.guardarLecturaPdf).not.toHaveBeenCalled();
  vista.unmount();
  let descargar!: (file: Blob) => void;
  api.descargarOriginalPdf.mockReturnValueOnce(new Promise<Blob>((resolve) => { descargar = resolve; }));
  mostrar();
  fireEvent.click(await screen.findByRole("button", { name: "Descargar PDF original" }));
  await waitFor(() => expect(api.descargarOriginalPdf).toHaveBeenCalledOnce());
  revokeAuthOperations();
  await act(async () => descargar(new Blob(["anterior"])));
  expect(descargarBlob).not.toHaveBeenCalled();
});

it("permite sustituir un retirado conservando la descarga y el estado de entrega sin releerlo", async () => {
  estado = { ...original, status: "withdrawn", withdrawalReason: "Mes incorrecto", version: 3, lectura };
  mostrar();
  await screen.findByText(/Motivo del retiro · Mes incorrecto/);
  expect(boton("Descargar PDF original")).toBeEnabled();
  expect(boton("Reintentar entrega")).toBeEnabled();
  expect(screen.getByLabelText(/Seleccionar PDF/)).toBeEnabled();
  expect(screen.queryByRole("button", { name: /Revisar lectura|Capturar manualmente|Reintentar lectura|Retirar PDF/ })).toBeNull();
  expect(api.leerEstadoPdf).not.toHaveBeenCalled();
});
