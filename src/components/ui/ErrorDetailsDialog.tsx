import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Copy, Check, X, FileJson } from "lucide-react";
import { useErrorReport, useRecoverableErrorReport, closeErrorReport, openErrorReport } from "@/lib/diagnostics/errorDetailsStore";
import { formatReportMarkdown, formatReportJson, type ErrorReport } from "@/lib/ui/errorReport";
import { extractErrorDetails } from "@/lib/ui/errorDetailsExtract";
import { dialogSize } from "@/components/ui/dialog.tokens";
import { cn } from "@/lib/utils";

function ErrorDetailsContent({ report }: { report: ErrorReport }) {
  const [status, setStatus] = useState("");
  const [copyError, setCopyError] = useState<unknown>(null);
  const diagnostic = copyError ? { ...report, clipboardError: extractErrorDetails(copyError) } : report;
  const json = formatReportJson(diagnostic);
  const markdown = formatReportMarkdown(report);
  const copy = async (kind: "json" | "md") => {
    try {
      await navigator.clipboard.writeText(kind === "json" ? json : markdown);
      setCopyError(null);
      setStatus(kind === "json" ? "JSON copiado" : "Reporte copiado");
    } catch (error) {
      setCopyError(error);
      setStatus("No se pudo copiar. Selecciona el JSON de abajo y cópialo manualmente.");
    }
  };
  return (
    <DialogContent className={cn(dialogSize["3xl"], "z-sentry")} overlayClassName="z-sentry">
      <DialogHeader>
        <DialogTitle>Detalles de la operación</DialogTitle>
        <DialogDescription>Comparte el JSON con soporte para identificar la operación y el aviso original.</DialogDescription>
      </DialogHeader>
      <textarea
        aria-label="JSON de diagnóstico"
        readOnly
        spellCheck={false}
        value={json}
        onFocus={(event) => event.currentTarget.select()}
        className="h-[min(40dvh,320px)] w-full resize-none overflow-auto rounded-md border bg-muted p-3 text-base md:text-body-sm font-mono focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      />
      {status && <p role={copyError ? "alert" : "status"} className="text-body-sm text-muted-foreground">{status}</p>}
      <DialogFooter className="gap-2 sm:gap-2">
        <Button onClick={() => void copy("json")}>
          {status === "JSON copiado" ? <Check className="size-4 mr-1" aria-hidden="true" /> : <Copy className="size-4 mr-1" aria-hidden="true" />}
          Copiar JSON
        </Button>
        <Button variant="outline" onClick={() => void copy("md")}><Copy className="size-4 mr-1" aria-hidden="true" />Copiar reporte</Button>
        <Button variant="ghost" onClick={closeErrorReport}><X className="size-4 mr-1" aria-hidden="true" />Cerrar</Button>
      </DialogFooter>
    </DialogContent>
  );
}

/** Keeps the latest error accessible after toast expiry, without database history. */
export function ErrorDetailsDialog() {
  const report = useErrorReport();
  const recoverable = useRecoverableErrorReport();
  return (
    <>
      {!report && recoverable && (
        <Button size="sm" variant="outline" className="fixed top-16 left-1/2 -translate-x-1/2 z-sentry rounded-full bg-background shadow-raised focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => openErrorReport(recoverable)}><FileJson className="size-4" aria-hidden="true" />Ver último diagnóstico</Button>
      )}
      <Dialog open={report !== null} onOpenChange={(open) => { if (!open) closeErrorReport(); }}>
        {report && <ErrorDetailsContent key={report.clientReportId ?? report.requestId} report={report} />}
      </Dialog>
    </>
  );
}
