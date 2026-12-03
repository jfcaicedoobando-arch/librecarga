/**
 * Handlers de conversión de prospecto a cliente, extraídos de
 * `useCotizacionDetalleHandlers` para mantenerlo bajo el límite de líneas
 * (Power-of-10); sin cambios de comportamiento.
 */
import { useState } from "react";

import {
  useConvertirProspectoACliente,
  type CotizacionRow,
} from "@/features/cotizacion/hooks/useCotizaciones";
import { fetchDatosFiscalesProspecto } from "@/features/cotizacion/services/datosFiscalesProspecto";
import { fetchContactoProspecto } from "@/features/cotizacion/services/contactoProspecto";
import { notifyError } from "@/lib/ui/appFeedback";
import { EMPTY_CLIENTE_FORM, type ClienteFormData } from "@/features/cliente/types/clienteForm";
import { validarClienteConversion } from "@/features/cliente/domain/validarClienteConversion";
import { ERROR_CODES } from "@/lib/domain/errorCatalog";

export function useConvertirProspectoHandlers(cotizacion: CotizacionRow | undefined) {
  const convertirProspecto = useConvertirProspectoACliente();
  const [showConvertir, setShowConvertir] = useState(false);
  const [clienteForm, setClienteForm] = useState<ClienteFormData>({ ...EMPTY_CLIENTE_FORM });

  /** Precarga contacto + datos fiscales del lead: el vendedor no recaptura nada. */
  const abrirDialogConvertir = async () => {
    if (!cotizacion) return;
    // v13.823.348 — si la precarga fiscal falla (red/permiso) el modal se abre
    // igual con los datos de contacto del lead y se avisa que hay que capturar
    // los datos fiscales a mano; antes la promesa rechazada dejaba al usuario
    // sin modal y sin mensaje.
    let fiscales = {};
    const faltaContacto = !cotizacion.prospecto_contacto || !cotizacion.prospecto_email || !cotizacion.prospecto_telefono;
    const [fiscalesRes, contactoRes] = await Promise.all([
      fetchDatosFiscalesProspecto(cotizacion.oportunidad_id ?? null).catch((err) => {
        notifyError(undefined, {
          error: err,
          title: "No se pudieron traer los datos fiscales del prospecto",
          description: "Puedes capturarlos manualmente para completar el alta.",
          method: "ABRIR_DIALOG_CONVERTIR",
          errorCode: ERROR_CODES.DB_ERROR,
        });
        return {};
      }),
      faltaContacto
        ? fetchContactoProspecto(cotizacion.oportunidad_id ?? null).catch(() => ({ contacto: "", email: "", telefono: "" }))
        : Promise.resolve({ contacto: "", email: "", telefono: "" }),
    ]);
    fiscales = fiscalesRes;
    setClienteForm({
      ...EMPTY_CLIENTE_FORM,
      nombre: cotizacion.prospecto_empresa || '',
      contacto: cotizacion.prospecto_contacto || contactoRes.contacto || '',
      email: cotizacion.prospecto_email || contactoRes.email || '',
      telefono: cotizacion.prospecto_telefono || contactoRes.telefono || '',
      ...fiscales,
    });
    setShowConvertir(true);
  };

  /**
   * P0 — una sola llamada: la RPC hace cliente + cotización + historial +
   * oportunidad + lead + bitácora en una transacción. Ya NO se propaga al CRM
   * después (antes podía quedar el cliente creado y el CRM sin actualizar).
   */
  const handleConvertir = async () => {
    if (!cotizacion) return;
    const errores = validarClienteConversion(clienteForm);
    const faltantes = Object.values(errores);
    if (faltantes.length > 0) {
      notifyError(undefined, {
        title: "Faltan datos del cliente",
        description: faltantes[0],
        method: "HANDLE_CONVERTIR",
        errorCode: ERROR_CODES.VALIDATION_FAILED,
      });
      return;
    }
    try {
      await convertirProspecto.mutateAsync({
        cotizacionId: cotizacion.id,
        clienteData: clienteForm,
      });
      // El toast lo emite `useConvertirProspectoACliente` (evita doble toast) y
      // sus invalidaciones ya terminaron cuando llegamos aquí.
      setShowConvertir(false);
    } catch {
      // Notificado por el hook de mutación; el diálogo NO se cierra.
    }
  };

  return {
    convertirProspecto,
    showConvertir,
    setShowConvertir,
    clienteForm,
    setClienteForm,
    abrirDialogConvertir,
    handleConvertir,
  };
}
