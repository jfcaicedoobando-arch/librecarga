import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, PDFDocumentLoadingTask, RenderTask } from "unpdf/pdfjs";
import { ChevronLeft, ChevronRight, ExternalLink, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";

const anchos = ["w-full", "w-[150%]", "w-[200%]", "w-[250%]", "w-[300%]"] as const;

function TextoRep({ pdf, pagina }: { pdf: PDFDocumentProxy; pagina: number }) {
  const [texto, actualizar] = useState("Preparando texto…");
  useEffect(() => {
    const sesion = captureAuthOperationScope();
    let vigente = true;
    async function leer() {
      const hoja = await pdf.getPage(pagina);
      const { items } = await hoja.getTextContent();
      return items.map(item => "str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "").join("").trim();
    }
    void leer().catch(() => "").then(contenido => {
      if (vigente && sesion.isCurrent()) actualizar(contenido || "Esta página no tiene texto disponible. Consulta el PDF original.");
    });
    return () => { vigente = false; };
  }, [pdf, pagina]);
  return <p className="whitespace-pre-wrap wrap-anywhere bg-background p-3 text-body" aria-live="polite">{texto}</p>;
}

type Props = { blob: Blob; url: string; title: string };

export function VistaPreviaRep({ blob, url, title }: Props) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [pagina, ir] = useState(1);
  const [error, fallo] = useState(false);
  const [zoom, ampliar] = useState(0);
  const [texto, verTexto] = useState(false);
  const [visible, mostrar] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const sesion = captureAuthOperationScope();
    let tarea: PDFDocumentLoadingTask | undefined;
    let vigente = true;
    const actual = () => vigente && sesion.isCurrent();
    async function cargar() {
      const [{ cargarDocumento }, data] = await Promise.all([import("./vendor-pdfjs"), blob.arrayBuffer()]);
      if (!actual()) return;
      tarea = cargarDocumento(data);
      const doc = await tarea.promise;
      if (actual()) setPdf(doc);
    }
    void cargar().catch(() => { if (actual()) fallo(true); });
    return () => {
      vigente = false;
      void tarea?.destroy().catch(() => {});
    };
  }, [blob]);

  useEffect(() => {
    const lienzo = canvas.current;
    if (!pdf || !lienzo) return;
    const sesion = captureAuthOperationScope();
    let vigente = true;
    let tarea: RenderTask | undefined;
    const actual = () => vigente && sesion.isCurrent();
    async function dibujar(doc: PDFDocumentProxy, elemento: HTMLCanvasElement) {
      const hoja = await doc.getPage(pagina);
      if (!actual()) return;
      const base = hoja.getViewport({ scale: 1 });
      const viewport = hoja.getViewport({ scale: Math.min(2.5, 1600 / base.width, 2400 / base.height) });
      elemento.width = Math.ceil(viewport.width);
      elemento.height = Math.ceil(viewport.height);
      tarea = hoja.render({ canvas: elemento, viewport });
      await tarea.promise;
      if (actual()) {
        elemento.parentElement?.scrollTo?.(0, 0);
        mostrar(pagina);
      }
    }
    void dibujar(pdf, lienzo).catch(() => { if (actual()) fallo(true); });
    return () => { vigente = false; tarea?.cancel(); };
  }, [pagina, pdf]);

  return <div className="flex size-full min-w-0 flex-col">
    <div className="flex flex-wrap items-center justify-between gap-1 border-b bg-background p-1.5 text-body-sm">
      {pdf && !error && <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon" aria-label="Página anterior" disabled={pagina === 1}
          onClick={() => ir(pagina - 1)}><ChevronLeft className="size-4" /></Button>
        <span aria-live="polite">{pagina} de {pdf.numPages}</span>
        <Button variant="ghost" size="icon" aria-label="Página siguiente" disabled={pagina === pdf.numPages}
          onClick={() => ir(pagina + 1)}><ChevronRight className="size-4" /></Button>
      </div>}
      <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 p-2 font-medium text-primary underline">
        Abrir PDF <ExternalLink aria-hidden className="size-4" />
      </a>
    </div>
    {pdf && !error && <div className="flex flex-wrap items-center justify-between gap-1 border-b bg-background px-1">
      {texto ? <span className="px-2 text-body-sm text-muted-foreground">Texto del REP</span> :
      <div className="flex items-center" role="group" aria-label="Ampliación del PDF">
        <Button type="button" variant="ghost" size="icon" aria-label="Reducir" disabled={zoom === 0}
          onClick={() => ampliar(zoom - 1)}><ZoomOut className="size-4" /></Button>
        <Button type="button" variant="ghost" size="sm" aria-label="Ajustar al ancho" disabled={zoom === 0}
          onClick={() => ampliar(0)}><span aria-live="polite">{100 + zoom * 50}%</span></Button>
        <Button type="button" variant="ghost" size="icon" aria-label="Ampliar" disabled={zoom === anchos.length - 1}
          onClick={() => ampliar(zoom + 1)}><ZoomIn className="size-4" /></Button>
      </div>}
      <Button type="button" variant="outline" size="sm" onClick={() => verTexto(!texto)}>
        {texto ? "Ver PDF" : "Ver texto"}
      </Button>
    </div>}
    {error ? <p role="alert" className="m-auto p-4 text-center text-body">No se pudo mostrar el complemento. Abre el PDF en otra pestaña o descárgalo.</p> :
      <div className="min-h-0 flex-1 overflow-auto bg-muted p-1" role="region" aria-label={title} tabIndex={0}>
        {pdf && texto && <TextoRep key={`texto-${pagina}`} pdf={pdf} pagina={pagina} />}
        {!texto && visible !== pagina && <p role="status" className="p-3 text-center text-body">Preparando página…</p>}
        <canvas key={pagina} ref={canvas} hidden={texto || visible !== pagina} role="img" aria-label={title + " · Página " + pagina}
          className={`mx-auto h-auto max-w-none bg-white shadow-sm ${anchos[zoom]}`} />
      </div>}
  </div>;
}
