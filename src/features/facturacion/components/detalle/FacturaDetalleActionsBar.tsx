import { sustitutaReanudable } from "../../domain/sustitucionCfdi";
import { esFacturaVigenteParaOperar } from "../../domain/facturaVigencia";
/**
 * FacturaDetalleActionsBar — construye las listas declarativas de acciones
 * (primary / secondary / more / destructive) que consume `DetalleActionBar`.
 *
 * Reglas por estado:
 * - Borrador: primary = Timbrar factura · destructivo = Eliminar borrador.
 * - Emitida con saldo: primary = Registrar pago (o Timbrar REP si hay REPs
 *   pendientes) · secondary = Enviar email + Descargar PDF.
 * - Emitida liquidada: primary = Enviar email · secondary = Descargar PDF.
 * - Cancelada/Sustituida: secondary = Descargar PDF + Acuse XML/PDF.
 * Descargas XML, Ver embarque, Sustituir/Cancelar CFDI y Reintentar acuse
 * viven en el menú "Más acciones" para no saturar el header.
 */
import {
  Stamp, Mail, FileText, FileCode2, Trash2, Replace, Ban,
  FileArchive, RefreshCw, HandCoins, SearchCheck, ExternalLink, Users,
} from "lucide-react";

import { DetalleActionBar, type DetalleActionItem } from "@/components/shared/DetalleActionBar";
import { usePermissions } from "@/hooks/shared/usePermissions";
import {
  buildPrimary,
  type FacturaActionsBarProps as Props,
} from "@/features/facturacion/components/detalle/facturaActionsBarPrimary";

function buildSecondary(props: Props, primaryId: string | null): DetalleActionItem[] {
  const { factura, flags, acuse } = props;
  const items: DetalleActionItem[] = [];
  const mostrarPdf = !!factura.factura_pdf_url || !flags.sinTimbrar;
  const mostrarXml = !!factura.factura_xml_url || !flags.sinTimbrar;

  if (esFacturaVigenteParaOperar(factura) && !flags.sinTimbrar && !flags.estaCancelada && primaryId !== "enviar") {
    items.push({ id: "enviar", label: "Enviar por email", icon: Mail, onClick: props.onEnviarEmail });
  }
  if (mostrarPdf) {
    items.push({
      id: "pdf", label: "Descargar PDF", icon: FileText, iconClassName: "text-destructive",
      onClick: () => props.onDownload(factura.factura_pdf_url, "pdf"),
    });
  }
  if (flags.estaCancelada && !!factura.acuse_cancelacion_xml) {
    items.push({
      id: "acuse-xml", label: "Acuse XML", icon: FileCode2, iconClassName: "text-info",
      onClick: acuse.descargarXml,
    });
    items.push({
      id: "acuse-pdf", label: "Acuse PDF", icon: FileArchive, iconClassName: "text-destructive",
      onClick: acuse.descargarPdf,
    });
  }
  if (mostrarXml) {
    items.push({
      id: "xml", label: "Descargar XML", icon: FileCode2, iconClassName: "text-info",
      onClick: () => props.onDownload(factura.factura_xml_url, "xml"),
    });
  }
  return items;
}

function buildHistoricalMore(factura: Props["factura"]): DetalleActionItem[] {
  if (!factura.sustituida_por) return [];
  return [{
    id: "ver-sustituta", label: "Ver factura sustituta", icon: ExternalLink,
    href: `/facturacion/${factura.sustituida_por}`,
  }];
}

function puedeAbrirSustitucion({ flags, factura }: Props): boolean {
  return flags.puedeSustituirCfdi || (flags.puedeCancelarCfdi && !!sustitutaReanudable(factura));
}

function buildMore(
  props: Props,
  primaryId: string | null,
  puedeRefacturar: boolean,
): DetalleActionItem[] {
  const { factura, flags, acuse, canEdit } = props;
  const items: DetalleActionItem[] = [];
  if (!esFacturaVigenteParaOperar(factura)) return buildHistoricalMore(factura);
  // B-002 (v13.320.32): si el primary es "Registrar pago" pero hay REP pendiente,
  // el "Timbrar REP" sigue disponible aquí; y viceversa.
  if (canEdit && flags.repPendiente && !flags.estaCancelada && primaryId !== "rep") {
    items.push({
      id: "rep", label: "Timbrar REP", icon: Stamp,
      onClick: () => { if (!props.timbrarRepPending) props.onTimbrarRep(); },
      loading: props.timbrarRepPending,
      disabled: props.timbrarRepPending,
    });
  }
  if (canEdit && flags.puedeRegistrarPago && primaryId !== "cobrar") {
    items.push({ id: "cobrar", label: "Registrar pago", icon: HandCoins, onClick: props.onRegistrarPago });
  }
  // "Ver embarque" se retiró: el expediente del header ya es link clickable.
  if (factura.facturapi_id) {
    items.push({
      id: "consultar-facturapi", label: "Verificar estatus en FacturApi",
      icon: SearchCheck, onClick: props.onConsultar,
    });
  }
  items.push(...buildHistoricalMore(factura));

  if (puedeAbrirSustitucion(props)) {
    items.push({ id: "sustituir", label: "Sustituir CFDI", icon: Replace, onClick: props.onSustituir });
  }
  // Ola 12 — refacturación a otro receptor (cliente pagó desde otra empresa).
  // Aplica a cualquier CFDI timbrado y vivo, incluso ya cobrado ("Pagada").
  // Sólo roles contables y de administración (espejo de `_assert_refacturador`).
  if (flags.puedeRefacturarReceptor && puedeRefacturar) {
    items.push({
      id: "refacturar", label: "Refacturar a otro receptor", icon: Users,
      onClick: props.onRefacturar,
    });
  }
  if (flags.puedeCancelarCfdi) {
    items.push({
      id: "cancelar", label: "Cancelar CFDI", icon: Ban, destructive: true, onClick: props.onCancelar,
    });
  }
  if (flags.estaCancelada && factura.acuse_cancelacion_status !== "accepted") {
    items.push({
      id: "reintentar-acuse", label: "Reintentar acuse", icon: RefreshCw,
      onClick: acuse.reintentar, loading: acuse.reintentando,
    });
  }
  return items;
}

export function FacturaDetalleActionsBar(props: Props) {
  const { canOperarRefacturacion } = usePermissions();
  const primary = buildPrimary(props);
  const secondary = buildSecondary(props, primary?.id ?? null);
  const more = buildMore(props, primary?.id ?? null, canOperarRefacturacion);
  const destructive: DetalleActionItem | null = esFacturaVigenteParaOperar(props.factura) && props.puedeEliminarBorrador
    ? {
        id: "eliminar-borrador", label: "Eliminar borrador", icon: Trash2,
        onClick: props.onEliminar, loading: props.eliminando,
      }
    : null;

  return (
    <DetalleActionBar
      primary={primary}
      secondary={secondary}
      more={more}
      destructive={destructive}
    />
  );
}
