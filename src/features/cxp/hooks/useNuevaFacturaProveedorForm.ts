/**
 * Hook controller para DialogNuevaFacturaProveedor.
 * Orquesta estado del formulario, parseo CFDI, validación y submit.
 */
import { useRef, useState } from "react";
import type { CapturaPendiente } from "../application/completarCapturaProveedor";
import { useQueryClient } from "@tanstack/react-query";
import { invalidateSeguroFacturaDependencies } from "@/lib/query/invalidateSeguroFacturaDependencies";
import type { VinculosState } from "./useNuevaFacturaProveedorForm.vinculos";
import { crearAccionesVinculos } from "./useNuevaFacturaProveedorForm.acciones";
import { useAuth } from "@/lib/contexts/AuthContext";
import { useOrgFilter } from "@/hooks/shared";
import type { CfdiParsedResponse, CfdiConceptoParsed } from "@/features/cxp/services";
import { useCrearFacturaProveedor } from "./useFacturaProveedorMutations";
import type { FacturaFormValues } from "@/features/cxp/types";
import type { EmbarqueSeleccionado } from "@/features/cxp/types";
import { addDays, validateFactura, aplicarProveedorAValues } from "./useNuevaFacturaProveedorForm.helpers";
import { isFechaEmisionValida, type MonedaTc } from "./useTcDofPorFecha";
import { aplicarCfdiParsed, aplicarPdfIaParsed } from "./useNuevaFacturaProveedorForm.applyParsed";
import { useConceptosManuales } from "./useConceptosManuales";
import { calcularCuadreCaptura, normalizarConceptoPersistible } from "../utils/conceptosPersistibles";
import { calcularTopeVinculacion } from "@/features/cxp/utils/topeVinculacion";
import { detectarCfdiDuplicado } from "./useNuevaFacturaProveedorForm.dup";
import { editarConceptoIa, eliminarConceptoIa } from "@/features/cxp/utils/conceptosIa";
import { useFacturaFormState } from "./useNuevaFacturaProveedorForm.state";
import { crearSubmit } from "./useNuevaFacturaProveedorForm.buildSubmit";
import { initialValues } from "./useNuevaFacturaProveedorForm.helpers";
import { useTotalesConceptosCaptura } from "./useTotalesConceptosCaptura";

export function useNuevaFacturaProveedorForm(
  /** `false` = el ciclo posterior falló: el formulario NO se limpia (reintento). */
  onDone: (facturaId?: string | null) => void | boolean | Promise<void | boolean>,
  initialEmbarqueAdHoc?: EmbarqueSeleccionado | null,
) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { organizationId } = useOrgFilter();
  const crear = useCrearFacturaProveedor();
  const manuales = useConceptosManuales();
  const manualTcRef = useRef(false);
  const submitEnCurso = useRef(false);
  const [enviando, setEnviando] = useState(false);
  const [capturaPendiente, setCapturaPendiente] = useState<CapturaPendiente | null>(null);
  const s = useFacturaFormState(initialEmbarqueAdHoc);
  const {
    values, setValues, errors, setErrors, mode, setMode,
    pendingCfdi, setPendingCfdi, cfdiConceptos, setCfdiConceptos,
    cfdiDuplicado, setCfdiDuplicado, askCrearProv, setAskCrearProv,
    vinculos, setVinculos, embarqueAdHoc, setEmbarqueAdHoc,
    tcOrigen, setTcOrigen, tcFechaAplicada, setTcFechaAplicada,
    tcDof, total,
  } = s;
  const totalesManuales = useTotalesConceptosCaptura({
    manual: mode === "manual" && !pendingCfdi && cfdiConceptos.length === 0,
    guardando: enviando || crear.isPending, conceptos: manuales.conceptos, values, setValues,
    onAplicar: () => setErrors((e) => ({ ...e, subtotal: undefined, iva: undefined, ieps: undefined })),
  });

  const handleChange = <K extends keyof FacturaFormValues>(k: K, v: FacturaFormValues[K]) => {
    setValues((prev) => {
      const next = { ...prev, [k]: v };
      if (k === "emision" || k === "diasCredito") {
        next.vencimiento = addDays(next.emision, Number(next.diasCredito) || 0);
      }
      // MNY P1.1: el T/C pertenece al par anterior (USD/MXN vs EUR/MXN). Al
      // cambiar la moneda se invalida de inmediato: la consulta al DOF es
      // asíncrona y guardar antes usaba la tasa vieja. Con `tc` vacío la
      // validación bloquea el guardado hasta tener la tasa del nuevo par o una
      // captura manual. En MXN nunca se conserva una tasa extranjera oculta.
      if (k === "moneda") next.tc = "";
      return next;
    });
    if (k === "tc") {
      manualTcRef.current = true;
      setTcOrigen(v ? "manual" : "vacio");
      setTcFechaAplicada(undefined);
    }
    if (k === "moneda") {
      // Al cambiar moneda reseteamos el origen para permitir auto-fetch nuevo.
      manualTcRef.current = false;
      setTcOrigen(v === "MXN" ? "vacio" : "vacio");
      setTcFechaAplicada(undefined);
      // Los montos vinculados están SIEMPRE en la moneda de la factura: si la
      // moneda cambia, lo pre-marcado antes ya no significa lo mismo (bug de
      // los "montos que sobran"). Se limpia y la precarga del buzón vuelve a
      // aplicarse convertida a la nueva moneda.
      setVinculos({});
    }
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  // v13.823.21 — Corrección de los conceptos que propuso la IA sobre un PDF
  // (sólo origen `pdf_ia`; el desglose del XML CFDI no se toca).
  const sincronizarConceptosIa = (conceptos: CfdiConceptoParsed[]) => {
    const normalizados = conceptos.map(normalizarConceptoPersistible);
    setCfdiConceptos(normalizados);
    const subtotal = calcularCuadreCaptura(
      0,
      normalizados.map((c) => ({ monto: Number(c.importe) || 0, cantidad: c.cantidad })),
    ).suma;
    setValues((prev) => ({ ...prev, subtotal: subtotal === 0 ? "" : String(subtotal) }));
  };
  const editarConceptoIaLinea = (idx: number, patch: Partial<CfdiConceptoParsed>) =>
    sincronizarConceptosIa(editarConceptoIa(cfdiConceptos, idx, patch));
  const eliminarConceptoIaLinea = (idx: number) =>
    sincronizarConceptosIa(eliminarConceptoIa(cfdiConceptos, idx));

  const obtenerDofManual = () => {
    if (values.moneda === "MXN") return;
    if (!isFechaEmisionValida(values.emision)) return;
    manualTcRef.current = false; // botón manual gana sobre "manual" previo
    tcDof.mutate({ moneda: values.moneda as MonedaTc, fecha: values.emision, silent: false });
  };

  const handleProveedor = (id: string, nombre: string, diasCreditoProv?: number) => {
    setValues((p) => aplicarProveedorAValues(p, id, nombre, diasCreditoProv));
    if (errors.provId) setErrors((e) => ({ ...e, provId: undefined }));
    setVinculos({});
    setEmbarqueAdHoc(null);
  };

  const { toggleVinculo, setVinculoMonto, aplicarSugerencias, limpiarVinculos } =
    crearAccionesVinculos(setVinculos, () => values.moneda);

  const reset = () => {
    setCapturaPendiente(null);
    setValues(initialValues());
    setErrors({});
    setMode("manual");
    setPendingCfdi(null);
    setCfdiConceptos([]);
    setCfdiDuplicado(null);
    manuales.limpiar();
    setAskCrearProv(null);
    setVinculos({});
    setEmbarqueAdHoc(initialEmbarqueAdHoc ?? null);
    setTcOrigen("vacio");
    setTcFechaAplicada(undefined);
    manualTcRef.current = false;
  };
  const parsedDeps = {
    organizationId,
    setValues, setErrors, setPendingCfdi, setCfdiConceptos,
    setAskCrearProv, setTcOrigen, setTcFechaAplicada, manualTcRef,
    // Si el documento (XML o PDF con IA) trae otra moneda, lo ya marcado quedó
    // congelado en la moneda anterior: se limpia para que no genere ajustes.
    monedaActual: values.moneda, setVinculos,
  };
  const handleCfdiParsed = async (data: CfdiParsedResponse, files: { xml: File; pdf: File | null }) => {
    setCfdiDuplicado(null);
    const ok = await aplicarCfdiParsed(parsedDeps, data, files);
    if (ok) setCfdiDuplicado(await detectarCfdiDuplicado(data.cfdi?.uuid));
    return ok;
  };
  const handlePdfIaParsed = (data: CfdiParsedResponse, files: { pdf: File }) =>
    aplicarPdfIaParsed(parsedDeps, data, files);
  const validate = (): boolean => {
    const next = validateFactura(values, total);
    setErrors(next);
    return Object.keys(next).length === 0;
  };
  // v13.339.0 (Q-02): si no hay CFDI, se persisten los conceptos capturados a mano.
  const conceptosAPersistir = cfdiConceptos.length > 0 ? cfdiConceptos : manuales.conceptos;
  const cuadreManual = calcularCuadreCaptura(Number(values.subtotal) || 0,
    manuales.conceptos.map((c) => ({ monto: Number(c.importe) || 0, cantidad: c.cantidad })));
  // Tope: lo vinculado a conceptos de embarque no puede exceder el subtotal.
  const topeVinculacion = calcularTopeVinculacion(Number(values.subtotal) || 0, vinculos as VinculosState);

  const onSuccess = async (facturaId?: string | null) => {
    void invalidateSeguroFacturaDependencies(qc);
    const cerrado = await onDone(facturaId);
    if (cerrado !== false) reset();
  };

  const iniciarCaptura = crearSubmit({
    values, total, userId: user?.id, organizationId,
    pendingCfdi, cfdiConceptos, conceptosAPersistir, vinculos, embarqueAdHoc,
    embarqueOrigenId: initialEmbarqueAdHoc?.embarqueId ?? null,
    cfdiDuplicado, topeVinculacion, cuadreManual, manuales,
    validate, crearMutateAsync: crear.mutateAsync,
    setFolioError: () => setErrors((e) => ({ ...e, folio: "Ya existe una factura viva con este folio y fecha para el proveedor. Si es un documento distinto, corrige el folio o la fecha de emisión." })),
    onSuccess,
    onPendiente: setCapturaPendiente,
  });

  const submit = async () => {
    if (submitEnCurso.current) return;
    submitEnCurso.current = true;
    setEnviando(true);
    try {
      if (capturaPendiente) {
        if (await capturaPendiente.reintentar()) {
          setCapturaPendiente(null);
          await onSuccess(capturaPendiente.facturaId);
        }
      } else {
        await iniciarCaptura();
      }
    } finally {
      submitEnCurso.current = false;
      setEnviando(false);
    }
  };

  return {
    values, errors, mode, setMode, total, pendingCfdi, cfdiConceptos, askCrearProv, setAskCrearProv,
    editarConceptoIa: editarConceptoIaLinea, eliminarConceptoIa: eliminarConceptoIaLinea,
    handleChange, handleProveedor, handleCfdiParsed, handlePdfIaParsed,
    vinculos, toggleVinculo, setVinculoMonto, aplicarSugerencias, limpiarVinculos,
    conceptosManuales: manuales, totalesManuales, cuadreManual, cfdiDuplicado, topeVinculacion,
    // Bloqueo de guardado: CFDI capturado, mutación en curso o tope excedido.
    puedeGuardar: !enviando && !cfdiDuplicado && !crear.isPending && !topeVinculacion.excede,
    embarqueAdHoc, setEmbarqueAdHoc,
    reset, submit, validate, capturaPendiente, isPending: enviando || crear.isPending, organizationId,
    tcOrigen, tcFechaAplicada, obtenerDofManual, dofLoading: tcDof.isPending,
  };
}
