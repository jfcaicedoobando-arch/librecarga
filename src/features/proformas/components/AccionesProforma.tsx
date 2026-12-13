/** Acciones del detalle de proforma, sujetas al estado y los permisos de la sesión. */
import { useRef, useState } from "react";
import {
  buildPrimaryItem,
  buildSecondaryItems,
  buildMoreItems,
} from "@/features/proformas/components/accionesProformaItems";
import { DetalleActionBar } from "@/components/shared/DetalleActionBar";
import { EnviarProformaDialog } from "@/features/proformas/components/EnviarProformaDialog";
import { RespuestaClienteManualDialog } from "@/features/proformas/components/RespuestaClienteManualDialog";
import { AlertaLimiteCreditoDialog } from "@/features/proformas/components/AlertaLimiteCreditoDialog";
import { useConvertirProformaDirecto } from "@/features/proformas/hooks/useConvertirProformaDirecto";
import {
  useValidarLimiteCredito,
  registrarExcesoCredito,
  type ValidarLimiteResultado,
} from "@/features/cliente/hooks/useValidarLimiteCredito";
import type { ProformaDetalleFull } from "@/features/proformas/services";
import { usePermissions } from "@/hooks/shared";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { resolverDiasCredito } from "@/features/proformas/domain/proformaDetalleHelpers";
import { useClienteAutorizacion } from "@/features/cliente/hooks/useClienteAutorizacion";
import { useAprobarProformaInterna } from "@/features/proformas/hooks/useAprobarProformaInterna";
import { BadgeClienteDeCasa } from "@/components/shared/BadgeClienteDeCasa";
import { computarFlags } from "@/features/proformas/components/accionesProformaFlags";
import { RefacturarProformaAccion } from "@/features/proformas/components/RefacturarProformaAccion";

interface Props {
  proforma: ProformaDetalleFull;
  downloadingId: string | null;
  onDescargar: () => void;
}

export function AccionesProforma({ proforma, downloadingId, onDescargar }: Props) {
  const cargando = downloadingId === proforma.id;
  const [enviarOpen, setEnviarOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState<null | "aceptada" | "rechazada">(null);
  const [creditoAlerta, setCreditoAlerta] = useState<ValidarLimiteResultado | null>(null);
  const { canEmitirFactura, canResponderProformaManual, canEditarProforma } = usePermissions();
  const { convertir, isPending: convirtiendo } = useConvertirProformaDirecto();
  const validarLimite = useValidarLimiteCredito();
  const consultaCreditoActiva = useRef(false);
  const [verificandoCredito, setVerificandoCredito] = useState(false);
  const { autorizacion } = useClienteAutorizacion(proforma.cliente_id ?? null);
  const { aprobar: aprobarInterna, isPending: aprobando } = useAprobarProformaInterna();

  const { facturada, cancelada, puedePublicar, tokenPublico, puedeConvertir, puedeResponder, mostrarHint, indicarRelevoFacturacion } = computarFlags(
    proforma,
    canEmitirFactura,
    canResponderProformaManual,
  );

  const ejecutarConversion = () => {
    if (!puedeConvertir) return;
    convertir({
      proformaIds: [proforma.id],
      organizationId: proforma.organization_id,
      fiscal: proforma.evaluacion_fiscal != null,
      diasCredito: resolverDiasCredito(
        proforma.dias_credito,
        proforma.cliente_full?.dias_credito,
      ).dias ?? 0,
    });
  };

  const onConvertir = async () => {
    if (!puedeConvertir || convirtiendo || creditoAlerta || consultaCreditoActiva.current) return;
    if (!proforma.cliente_id) {
      ejecutarConversion();
      return;
    }
    consultaCreditoActiva.current = true;
    setVerificandoCredito(true);
    try {
      const resultado = await validarLimite({
        clienteId: proforma.cliente_id,
        clienteNombre: proforma.cliente_nombre,
        montoAdicionalMxn: Number(proforma.total_mxn ?? 0),
        montoAdicionalUsd: Number(proforma.total_usd ?? 0),
      });
      if (resultado?.rebasa) {
        setCreditoAlerta(resultado);
        return;
      }
    } catch (err) {
      notifyError(undefined, { title: "No se pudo validar el límite de crédito", error: err });
      if (proforma.total_usd) return;
    } finally {
      consultaCreditoActiva.current = false;
      setVerificandoCredito(false);
    }
    ejecutarConversion();
  };

  const onConfirmarExceso = async () => {
    if (!puedeConvertir || !creditoAlerta || !proforma.cliente_id) return;
    await registrarExcesoCredito({
      clienteId: proforma.cliente_id,
      clienteNombre: proforma.cliente_nombre,
      totalProyectadoMxn: creditoAlerta.totalProyectadoMxn,
      limiteMxn: creditoAlerta.exposicion.limiteMxn ?? 0,
      excedenteMxn: creditoAlerta.excedentePotencialMxn,
      origen: "proforma_convertir",
    });
    setCreditoAlerta(null);
    ejecutarConversion();
  };

  // v13.624.0 — cliente de casa: aprobación interna en un clic (sin diálogo de
  // "respuesta del cliente", porque no hay respuesta que registrar).
  const puedeAprobarInterna =
    !autorizacion.requiereAutorizacionProforma &&
    puedeResponder;

  const primary = buildPrimaryItem({
    puedeConvertir,
    puedeAprobarInterna,
    convirtiendo,
    verificandoCredito,
    aprobando,
    onConvertir,
    onAprobarInterna: () => aprobarInterna(proforma.id),
  });

  const secondary = buildSecondaryItems({
    facturada,
    cargando,
    puedeAprobarInterna,
    puedeResponder: puedeResponder && !puedeAprobarInterna,
    // VF-20: el vendedor (sólo lectura) no ve la acción de envío.
    puedeEnviar: canEditarProforma && puedePublicar,
    onDescargar,
    onEnviar: () => setEnviarOpen(true),
    onAceptarManual: () => setManualOpen("aceptada"),
    onRechazarManual: () => setManualOpen("rechazada"),
  });

  const more = buildMoreItems({
    tokenPublico,
    embarqueId: proforma.embarque_id ?? null,
    onCopiarLiga: (liga) => {
      void navigator.clipboard.writeText(liga).then(
        () => notifySuccess(undefined, { title: "Liga del portal copiada" }),
        (err) => notifyError(undefined, { title: "No se pudo copiar la liga", error: err }),
      );
    },
  });

  return (
    <div className="space-y-2">
      <DetalleActionBar primary={primary} secondary={secondary} more={more} />
      {!cancelada && canEmitirFactura && (
        <RefacturarProformaAccion proformaId={proforma.id} numero={proforma.numero ?? ""} habilitada />
      )}
      {!autorizacion.requiereAutorizacionProforma && <BadgeClienteDeCasa tipo="proforma" />}
      {indicarRelevoFacturacion && (
        <p className="text-body-sm text-muted-foreground">
          Lista para facturar. Pide a una persona con permiso de emisión que cree el borrador.
        </p>
      )}
      {mostrarHint && (
        <HintRespuestaCliente requiereAutorizacion={autorizacion.requiereAutorizacionProforma} puedeResponder={canResponderProformaManual} />
      )}
      {puedePublicar && (
        <>
          <EnviarProformaDialog open={enviarOpen} onOpenChange={setEnviarOpen} proforma={proforma} />
          {manualOpen && (
            <RespuestaClienteManualDialog
              open={!!manualOpen}
              onOpenChange={(o) => { if (!o) setManualOpen(null); }}
              proformaId={proforma.id}
              numero={proforma.numero ?? ""}
              modo={manualOpen}
            />
          )}
          <AlertaLimiteCreditoDialog
            resultado={creditoAlerta}
            clienteNombre={proforma.cliente_nombre}
            montoNuevaFactura={creditoAlerta ? creditoAlerta.totalProyectadoMxn - creditoAlerta.exposicion.enUsoMxn : 0}
            onOpenChange={(o) => { if (!o) setCreditoAlerta(null); }}
            onConfirm={onConfirmarExceso}
          />
        </>
      )}
    </div>
  );
}

function HintRespuestaCliente({ requiereAutorizacion, puedeResponder }: {
  requiereAutorizacion: boolean; puedeResponder: boolean;
}) {
  const texto = requiereAutorizacion
    ? "Para facturar, el cliente debe aceptar la proforma."
    : puedeResponder
      ? "No hace falta esperar respuesta del cliente. Aprueba internamente para continuar; enviarla por correo es opcional."
      : "No hace falta esperar respuesta del cliente. Pide a un administrador o gerente que la apruebe internamente para continuar.";
  return <p className="text-body-sm text-muted-foreground">{texto}</p>;
}
