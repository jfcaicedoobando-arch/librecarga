/**
 * Pestaña "Documentos" del detalle de factura emitida: archivos del CFDI
 * (PDF y XML) y acuse de cancelación cuando existe. Da paridad con el
 * detalle de facturas recibidas (v13.350.0).
 */
import { FileCode2, FileText, ShieldCheck } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { useDescargarCfdi } from "@/features/facturacion/hooks/useDescargarCfdi";
import type { FacturaDetalle } from "@/features/facturacion/services/detail";
import { descargarBlob } from "@/lib/downloadBlob";

interface Props {
  factura: FacturaDetalle;
}

interface FilaProps {
  label: string;
  icon: React.ReactNode;
  disponible: boolean;
  etiquetaAccion: string;
  onAccion: () => void;
}

function DocumentoRow({ label, icon, disponible, etiquetaAccion, onAccion }: FilaProps) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border bg-muted/30 px-3 py-2">
      <div className="flex min-w-0 items-center gap-3">
        <span className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-label font-bold text-primary">
          {icon}
          {label}
        </span>
        <span className="text-body-sm text-muted-foreground">
          {disponible ? "Disponible" : "No disponible"}
        </span>
      </div>
      <Button
        variant="ghost"
        size="sm"
        className="min-h-11 md:min-h-0 h-7 shrink-0 px-2"
        disabled={!disponible}
        onClick={onAccion}
      >
        {etiquetaAccion}
      </Button>
    </div>
  );
}

/** El acuse llega como XML embebido: se descarga como archivo local. */
function descargarAcuse(xml: string, numero: string) {
  const blob = new Blob([xml], { type: "application/xml" });
  descargarBlob(blob, `Acuse_cancelacion_${numero}.xml`);
}

export function FacturaDocumentosSection({ factura }: Props) {
  const descargar = useDescargarCfdi(factura.id);
  const timbrada = !!factura.uuid_fiscal;
  const acuse = factura.acuse_cancelacion_xml ?? null;

  return (
    <Card>
      <CardContent className="space-y-3 pt-6">
        <SectionHeading as="h2" variant="overline" className="border-b pb-2">
          Documentos del CFDI
        </SectionHeading>
        <div className="flex flex-col gap-2">
          <DocumentoRow
            label="PDF"
            icon={<FileText className="h-4 w-4" />}
            disponible={timbrada}
            etiquetaAccion="Abrir PDF"
            onAccion={() => void descargar(factura.factura_pdf_url ?? null, "pdf")}
          />
          <DocumentoRow
            label="XML"
            icon={<FileCode2 className="h-4 w-4" />}
            disponible={timbrada}
            etiquetaAccion="Abrir XML"
            onAccion={() => void descargar(factura.factura_xml_url ?? null, "xml")}
          />
          {acuse ? (
            <DocumentoRow
              label="ACUSE"
              icon={<ShieldCheck className="h-4 w-4" />}
              disponible
              etiquetaAccion="Descargar acuse"
              onAccion={() => descargarAcuse(acuse, factura.numero)}
            />
          ) : null}
        </div>
        {!timbrada && (
          <p className="text-body-sm text-muted-foreground">
            Los archivos fiscales se generan al timbrar la factura.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
