import { useRef, useState } from "react";
import { ChevronDown, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DialogDescargarZipMes } from "./DialogDescargarZipMes";
import type { FacturasEmitidasProps } from "./facturasEmitidasProps";

export function FacturasExportMenu({ acciones, rangoInvertido }: {
  acciones: FacturasEmitidasProps["acciones"];
  rangoInvertido: boolean;
}) {
  const exportarRef = useRef<HTMLButtonElement>(null);
  const [zipMesOpen, setZipMesOpen] = useState(false);
  const filtradosDeshabilitados = rangoInvertido || acciones.exportacionDeshabilitada;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button ref={exportarRef} variant="outline" className="shrink-0 gap-2 max-md:size-11 max-md:p-0">
            <Download className="size-4" aria-hidden />
            <span className="max-md:sr-only">{acciones.exportando ? "Exportando…" : "Exportar"}</span>
            <ChevronDown className="hidden size-4 opacity-60 md:block" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          <DropdownMenuItem disabled={filtradosDeshabilitados} onClick={acciones.exportarFacturasCsv}>
            CSV de resultados filtrados
          </DropdownMenuItem>
          <DropdownMenuItem disabled={filtradosDeshabilitados} onClick={acciones.exportarLayoutContable}>
            Layout de resultados filtrados
          </DropdownMenuItem>
          <DropdownMenuItem aria-label="ZIP del mes (PAC)" onClick={() => setZipMesOpen(true)}>
            <span>
              <span className="block">ZIP del mes (PAC)</span>
              <span className="block text-label text-muted-foreground">Paquete PDF+XML generado por el PAC</span>
            </span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <DialogDescargarZipMes open={zipMesOpen} onOpenChange={setZipMesOpen}
        onCloseAutoFocus={(event) => {
          if (!exportarRef.current) return;
          event.preventDefault();
          exportarRef.current.focus();
        }} />
    </>
  );
}
