// @vitest-environment jsdom
import { PDFDocument } from "pdf-lib";
import { expect, it } from "vitest";
import { inspeccionarPdf } from "../inspeccionarPdf";

it("rechaza archivos vacíos, fuera de tamaño, renombrados o truncados antes de procesar", async () => {
  for (const archivo of [
    new File([], "vacio.pdf"),
    new File(["texto"], "datos.txt"),
    new File([new Uint8Array(10 * 1024 * 1024 + 1)], "grande.pdf"),
    new File(["%PDF-1.7"], "parcial.pdf"),
    new File(["falso %%EOF"], "falso.pdf"),
  ]) expect((await inspeccionarPdf(archivo)).error).toMatch(/PDF/);
});

it("un PDF con marcador de protección o con demasiadas páginas exige otra copia", async () => {
  const doc = await PDFDocument.create();
  for (let i = 0; i <= 500; i++) doc.addPage();
  const archivo = async () => new File([Uint8Array.from(await doc.save())], "prueba.pdf");
  expect((await inspeccionarPdf(await archivo())).error).toMatch(/500 páginas/);
  doc.context.trailerInfo.Encrypt = doc.context.register(doc.context.obj({ Filter: "Standard" }));
  expect((await inspeccionarPdf(await archivo())).error).toMatch(/contraseña/);
});
