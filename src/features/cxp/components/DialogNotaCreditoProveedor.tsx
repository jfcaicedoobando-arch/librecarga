/**
 * Registrar una nueva nota de crédito de proveedor contra una factura.
 * v13.305.11 · Soporta carga automática desde XML CFDI (nota de crédito
 * mexicana) además de la captura manual existente.
 */
import { useState } from "react";
import { baseNcProveedor } from "@/lib/financial/baseNcProveedor";
import { FileMinus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { formatCurrency } from "@/lib/formatters";
import { useCrearNotaCredito, useSubirArchivosNcProveedor } from "@/features/cxp/hooks/useNotasCreditoProveedor";
import { useNcProveedorTipoCambio } from "@/features/cxp/hooks/useNcProveedorTipoCambio";
import { useNotaCreditoProveedorCaptura } from "@/features/cxp/hooks/useNotaCreditoProveedorCaptura";
import { useOrgFilter } from "@/hooks/shared";
import { NuevaNotaCreditoFormFields } from "./NuevaNotaCreditoFormFields";
import { buildNcPrefillFromCfdi, origenNcValido, xmlNcVerificado } from "./ncFromCfdi";
import { esCruceNoConvertible, montoNcEnMonedaFactura } from "../domain/ncMonedaProveedor";
import { construirNcProveedorPayload } from "../domain/ncProveedorPayload";
import { NcProveedorAvisos } from "./NcProveedorAvisos";
import { notifyError } from "@/lib/ui/appFeedback";
import type {
  MonedaNotaCreditoProveedor as MonedaNC,
} from "@/features/cxp/types";
import type { CfdiParsedResponse } from "@/features/cxp/services";
interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  facturaId: string;
  monedaFactura: MonedaNC;
  saldoFactura: number;
}
export function DialogNotaCreditoProveedor({ open, onOpenChange, facturaId, monedaFactura, saldoFactura }: Props) {
  const {
    mode, setMode, folio, setFolio, fecha, setFecha, monto, setMonto, subtotal, setSubtotal,
    moneda, setMoneda, tipoCambio, setTipoCambio, motivo, setMotivo, descripcion, setDescripcion,
    parsedCfdi, setParsedCfdi, cfdiFiles, setCfdiFiles, uuidFiscal, setUuidFiscal, isDirty, reset,
  } = useNotaCreditoProveedorCaptura(open, monedaFactura);
  const crear = useCrearNotaCredito(facturaId);
  const subirAdjuntos = useSubirArchivosNcProveedor(facturaId);
  const busy = crear.isPending || subirAdjuntos.isPending;
  const { organizationId } = useOrgFilter();
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const montoNum = Number(monto);
  const baseValida = baseNcProveedor(subtotal) !== null;
  const conversion = useNcProveedorTipoCambio({ open, fecha, moneda, monedaFactura, tipoCambio });
  const cruceInvalido = esCruceNoConvertible(moneda, monedaFactura);
  const montoEnFactura = montoNcEnMonedaFactura(montoNum, moneda, monedaFactura, conversion.tipoCambio);
  const excede = montoEnFactura !== null && montoEnFactura > saldoFactura + 0.01;
  const valido = !fechaInvalida && baseValida && origenNcValido(mode, parsedCfdi, facturaId, cfdiFiles.xml) && Boolean(folio.trim()) && Boolean(fecha) && Number.isFinite(montoNum) && montoNum > 0 && montoEnFactura !== null && !excede && conversion.disponible;
  const handleOpenChange = (o: boolean) => {
    onOpenChange(o);
    if (!o) reset();
  };
  const clearCfdi = () => {
    setParsedCfdi(null);
    setCfdiFiles({ xml: null, pdf: null });
    setUuidFiscal(null);
  };
  const handleCfdiParsed = (data: CfdiParsedResponse, files: { xml: File; pdf: File | null }) => {
    if (!xmlNcVerificado(data, facturaId)) {
      clearCfdi();
      notifyError(undefined, { title: "No se pudo verificar el XML contra esta factura. Vuelve a procesarlo.", method: "NC_PROVEEDOR_IDENTIDAD" });
      return false;
    }
    const prefill = buildNcPrefillFromCfdi(data);
    setFolio(prefill.folio);
    setFecha(prefill.fecha);
    setMonto(prefill.monto);
    setSubtotal(prefill.subtotal);
    if (prefill.moneda) setMoneda(prefill.moneda);
    setTipoCambio(prefill.tipoCambio);
    setDescripcion(prefill.descripcion);
    setUuidFiscal(prefill.uuidFiscal);
    setParsedCfdi(data);
    setCfdiFiles({ xml: files.xml, pdf: files.pdf });
  };
  const onSubmit = async () => {
    if (!valido || busy) return;
    const payload = construirNcProveedorPayload({
      facturaId, folio, fecha, monto: montoNum, subtotal: Number(subtotal),
      moneda, monedaFactura, tipoCambio: conversion.tipoCambio,
      motivo, descripcion, uuidFiscal,
    });
    try {
      const created = await crear.mutateAsync(payload);
      if (created?.id && (cfdiFiles.xml || cfdiFiles.pdf)) {
        await subirAdjuntos.mutateAsync({
          ncId: created.id,
          organizationId,
          xmlFile: cfdiFiles.xml,
          pdfFile: cfdiFiles.pdf,
        }).catch(() => undefined);
      }
      onOpenChange(false);
      reset();
    } catch (err) {
      // El error ya lo muestra useCrearNotaCredito; no duplicar toast.
      // SAFECAST: no propagamos el error para evitar doble toast.
      void err;
    }
  };
  const motivoLabel = ["Devolución", "Bonificación", "Descuento", "Error de facturación", "Cancelación", "Otro"][
    ["Devolucion", "Bonificacion", "Descuento", "ErrorFacturacion", "Cancelacion", "Otro"].indexOf(motivo)
  ] ?? "—";
  const footer = (
    <>
      <FormDialogCancelarBoton onCancelar={() => handleOpenChange(false)} disabled={busy} />
      <Button disabled={!valido || busy} loading={busy} onClick={onSubmit}>
        {busy ? "Guardando…" : "Registrar"}
      </Button>
    </>
  );
  return (
    <FormDialogShell
      open={open}
      onOpenChange={handleOpenChange}
      icon={FileMinus}
      title="Registrar nota de crédito"
      description="Emite una NC contra el saldo pendiente de la factura seleccionada."
      size="lg"
      footer={footer}
      isDirty={isDirty}
      busy={busy}
    >
      <dl className="grid grid-cols-3 gap-4 border-b pb-3 -mt-1">
        <div>
          <dt className="text-overline text-muted-foreground">Saldo factura</dt>
          <dd className={`text-body font-semibold tabular-nums ${saldoFactura > 0.01 ? "text-warning" : "text-foreground"}`}>
            {formatCurrency(saldoFactura, monedaFactura)}
          </dd>
        </div>
        <div>
          <dt className="text-overline text-muted-foreground">Moneda</dt>
          <dd className="text-body font-semibold text-foreground">{monedaFactura}</dd>
        </div>
        <div>
          <dt className="text-overline text-muted-foreground">Motivo</dt>
          <dd className="text-body font-semibold text-foreground truncate">{motivoLabel}</dd>
        </div>
      </dl>
      <NuevaNotaCreditoFormFields
        origen={{ mode, facturaId, onModeChange: (next) => { clearCfdi(); setMode(next); }, parsedCfdi, onCfdiParsed: handleCfdiParsed, onClearCfdi: clearCfdi }}
        datos={{
          folio, onFolioChange: setFolio,
          fecha, onFechaChange: setFecha, onFechaInvalidChange: setFechaInvalida,
          monto, onMontoChange: setMonto,
          subtotal, onSubtotalChange: setSubtotal,
          motivo, onMotivoChange: setMotivo,
          descripcion, onDescripcionChange: setDescripcion,
        }}
        divisa={{
          monedaFactura, saldoFactura,
          moneda, onMonedaChange: setMoneda,
          tipoCambio, onTipoCambioChange: setTipoCambio,
        }}
      />
      <NcProveedorAvisos
        cruceInvalido={cruceInvalido}
        moneda={moneda}
        monedaFactura={monedaFactura}
        montoEnFactura={montoEnFactura}
        excede={excede}
        conversion={conversion}
      />
    </FormDialogShell>
  );
}
