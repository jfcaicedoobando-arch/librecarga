/**
 * Pestaña "Documentos" del detalle de factura de proveedor: adjuntos del
 * CFDI (XML y PDF). Extraído de `InfoFacturaSection` para dar paridad con
 * el detalle de facturas emitidas (v13.350.0).
 * v13.427.0 — Respaldo: si faltan los adjuntos propios se ofrecen los del
 * documento del buzón que originó la factura.
 */
import { ExpedienteInvoice } from "./ExpedienteInvoice";
import { CoberturaInvoice } from "./CoberturaInvoice";
import { FileCode2, FileText, Paperclip } from "lucide-react";
import { DocumentoSectionTitle } from "@/components/shared/documento/DocumentoSectionTitle";
import {
  useAdjuntarArchivoCfdiFactura,
  useQuitarArchivoCfdiFactura,
} from "@/features/cxp/hooks/useAdjuntoFacturaProveedor";
import { useEntranteDeFactura } from "@/features/cxp/hooks/useEntranteDeFactura";
import { AdjuntoRow } from "@/features/cxp/components/InfoFacturaSection.parts";
import { AdjuntosDelBuzon } from "./AdjuntosDelBuzon";
import type { FacturaCxP, TipoAdjuntoCfdi } from "@/features/cxp/services";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";

interface Props {
  factura: FacturaCxP;
  canEdit?: boolean;
  piloto?: boolean;
}

export function DocumentosProveedorSection({ factura: f, canEdit = false, piloto }: Props) {
  const { organizationId } = useOrgActiva();
  const adjuntar = useAdjuntarArchivoCfdiFactura();
  const quitar = useQuitarArchivoCfdiFactura();
  const ocultarCfdi = f.proveedor_origen === "Extranjero" && !f.uuid_fiscal;
  const puedeEditarAdjuntos = canEdit && f.estado !== "Cancelada";
  const faltaPdf = !f.archivo_pdf_url;
  const faltaXml = !f.archivo_xml_url;
  const buscarRespaldo = !ocultarCfdi && (faltaPdf || faltaXml);
  const { data: entrante, isLoading, isError, isFetching, refetch } = useEntranteDeFactura(f.id, buscarRespaldo);

  if (ocultarCfdi && !piloto) return null;

  const handleUpload = (file: File, tipo: TipoAdjuntoCfdi) =>
    adjuntar.mutate({ facturaId: f.id, organizationId, tipo, file });
  const handleRemove = (path: string, tipo: TipoAdjuntoCfdi) =>
    quitar.mutate({ facturaId: f.id, organizationId, path, tipo });
  const busyTipo = tipoOcupado(adjuntar,quitar);


  return (
    <section className="space-y-3">
      <DocumentoSectionTitle
        title={ocultarCfdi?"Invoice extranjera":"Documentos del CFDI"}
        icon={<Paperclip className="h-4 w-4" />}
      />
      <div className="flex flex-col gap-2">
        {!ocultarCfdi && <AdjuntoRow
          label="XML" icon={<FileCode2 className="h-4 w-4" />}
          path={f.archivo_xml_url} tipo="XML"
          canEdit={puedeEditarAdjuntos}
          isUploading={busyTipo === "XML"}
          onUpload={handleUpload} onRemove={handleRemove}
        />}
        <AdjuntoRow
          label="PDF" icon={<FileText className="h-4 w-4" />}
          path={f.archivo_pdf_url} tipo="PDF"
          canEdit={puedeEditarAdjuntos}
          isUploading={busyTipo === "PDF"}
          onUpload={handleUpload} onRemove={handleRemove}
        />
      </div>
      {buscarRespaldo && isLoading && (
        <p role="status" className="text-body-sm text-muted-foreground">Buscando adjuntos del buzón…</p>
      )}
      {buscarRespaldo && isError && (
        <ErrorStateInline
          title="No pudimos buscar los adjuntos del buzón"
          message="Los adjuntos propios de la factura siguen disponibles."
          onRetry={() => void refetch()}
          retrying={isFetching}
        />
      )}
      {entrante && (
        <AdjuntosDelBuzon entrante={entrante} faltaPdf={faltaPdf} faltaXml={faltaXml} />
      )}
      <DetalleFiscal extranjero={ocultarCfdi} org={organizationId} factura={f} editar={puedeEditarAdjuntos} />
    </section>
  );
}

function DetalleFiscal({ extranjero, org, factura, editar }: {
  extranjero: boolean; org?: string | null; factura: FacturaCxP; editar: boolean;
}) {
  if (!extranjero) return <p className="text-body-sm text-muted-foreground">
        El XML es la fuente fiscal del documento; el PDF es la representación
        impresa que envía el proveedor.
      </p>;
  if (!org) return <p role="status">Comprobando la empresa activa…</p>;
  return <>
    <CoberturaInvoice factura={factura} org={org} />
    <ExpedienteInvoice key={org + factura.id} id={factura.id} org={org} editar={editar} />
  </>;
}

function tipoOcupado(adjuntar: ReturnType<typeof useAdjuntarArchivoCfdiFactura>, quitar: ReturnType<typeof useQuitarArchivoCfdiFactura>) {
  if(adjuntar.isPending) return adjuntar.variables?.tipo;
  if(quitar.isPending) return quitar.variables?.tipo;
  return undefined;
}
