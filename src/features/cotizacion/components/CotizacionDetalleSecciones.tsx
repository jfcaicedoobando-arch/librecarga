import { useState } from "react";
import { Button } from "@/components/ui/button";
import { RecotizarModal } from "@/features/cotizacion/components/versionado/RecotizarModal";
import { accionesCotizacionPermitidas, puedeEscribirCotizaciones } from "@/features/cotizacion/domain/cotizacion";
import { visibilidadAcciones } from "@/features/cotizacion/domain/cotizacionDetalleAccionesVisibilidad";
import {
  AccionesCaptura,
  AccionesBorradorOEnviada,
  AccionCrearEmbarque,
} from "@/features/cotizacion/components/CotizacionDetalleAccionesBotones";
import type { AppRole } from "@/types/appRole";
import { APROBAR_TARIFA_COTIZACION, hasRole } from "@/lib/access/permissionMatrix";
import { AutorizacionCotizacion } from "@/features/cotizacion/components/autorizacion/AutorizacionCotizacion";
import { esAutorizadorCotizacion, requiereAutorizacionParaAvanzar } from "@/features/cotizacion/domain/autorizacionCotizacion";
import { BadgeClienteDeCasa } from "@/components/shared/BadgeClienteDeCasa";

export { CotizacionDetalleEmbarques } from "@/features/cotizacion/components/CotizacionDetalleEmbarques";

interface AutorizacionInterna {
  autorizadaAt?: string | null;
  autorizacionSolicitadaAt?: string | null;
  margenAutorizado?: number | null;
  clienteEspecial?: boolean;
}

interface AccionesProps {
  estado: string;
  esProspecto: boolean;
  numContenedores: number;
  cotizacionId: string;
  version?: number;
  operacion?: {
    tarifaOriginalId?: string | null;
    tieneEmbarquesVinculados?: boolean;
    handoverPendiente?: boolean;
  };
  onCambiarEstado: (e: "Enviada" | "Aceptada" | "Rechazada") => void;
  onAbrirConvertir: () => void;
  total: number;
  rol: AppRole | null | undefined;
  /** Q-04b — usuario que creó la cotización (segregación de funciones). */
  creadaPor?: string | null;
  /** Q-04b — usuario autenticado. */
  usuarioActual?: string | null;
  /** v13.624.0 — política del cliente: ¿requiere autorizar cotizaciones? */
  requiereAutorizacionCliente?: boolean;
  /** P0 — ¿el rol puede dar de alta clientes? (espejo de la RPC de conversión). */
  puedeAltaCliente?: boolean;
  /** P0 — la conversión exige oportunidad ligada (cotización ganadora). */
  tieneOportunidad?: boolean;
  autorizacionInterna?: AutorizacionInterna;
  fiscalPendiente?: boolean;
  /** Cotización marítima FCL en borrador sin tarifa vigente: impide emitir/autorizar. */
  faltaTarifaMaritima?: boolean;
}

export function CotizacionDetalleAcciones(props: AccionesProps) {
  const { estado, numContenedores, cotizacionId, version, onCambiarEstado, onAbrirConvertir, total, rol,
    requiereAutorizacionCliente = true, autorizacionInterna, faltaTarifaMaritima = false } = props;
  const [recotizarOpen, setRecotizarOpen] = useState(false);
  const { acciones, visibilidad } = resolverAcciones(props);
  const {
    esEnCaptura, mostrarAceptarRechazar, mostrarConvertirCliente,
    mostrarCrearEmbarque, mostrarFaltaVenta, mostrarRecotizar,
  } = visibilidad;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {!requiereAutorizacionCliente && <BadgeClienteDeCasa tipo="cotizacion" />}
      {esEnCaptura && !faltaTarifaMaritima && <AutorizacionEnCaptura cotizacionId={cotizacionId} estado={estado} rol={rol}
        total={total} autorizacionInterna={autorizacionInterna} />}
      {esEnCaptura && faltaTarifaMaritima && (
        <span role="status" className="text-body-sm text-warning">
          Sin tarifa marítima vigente: edita la cotización para vincular una tarifa antes de autorizar o emitir.
        </span>
      )}
      {esEnCaptura && (
        <AccionesCaptura
          cotizacionId={cotizacionId}
          onCambiarEstado={onCambiarEstado}
          puedeEnviar={acciones.enviar}
          esSolicitada={estado === "Solicitada"}
          total={total}
        />
      )}
      {mostrarAceptarRechazar && <AccionesBorradorOEnviada onCambiarEstado={onCambiarEstado} puedeAceptar={acciones.aceptar} puedeRechazar={acciones.rechazar} />}
      {mostrarConvertirCliente && (
        <Button size="sm" onClick={onAbrirConvertir}>Convertir a Cliente</Button>
      )}
      {mostrarCrearEmbarque && <AccionCrearEmbarque tarifaOriginalId={props.operacion?.tarifaOriginalId} cotizacionId={cotizacionId} numContenedores={numContenedores} />}
      {mostrarFaltaVenta && (
        <span className="self-center text-body-sm text-muted-foreground">
          Para crear el embarque falta capturar los conceptos de venta con importe (total en $0.00).
        </span>
      )}
      {mostrarRecotizar && (
        <>
          <Button variant="outline" size="sm" onClick={() => setRecotizarOpen(true)}>
            Re-cotizar
          </Button>
          <RecotizarModal
            open={recotizarOpen}
            onOpenChange={setRecotizarOpen}
            cotizacionId={cotizacionId}
            versionActual={version ?? 1}
          />
        </>
      )}
    </div>
  );
}

function estaFrenada(
  estado: AccionesProps["estado"],
  autorizacionInterna: AccionesProps["autorizacionInterna"],
  esProspecto: boolean,
  fiscalPendiente: boolean,
  faltaTarifaMaritima: boolean,
) {
  const { clienteEspecial = false, autorizadaAt = null } = autorizacionInterna ?? {};
  const bloqueada = !clienteEspecial && requiereAutorizacionParaAvanzar(estado, autorizadaAt);
  return bloqueada || esProspecto || fiscalPendiente || faltaTarifaMaritima;
}

function resolverAcciones({ estado, total, rol, creadaPor, usuarioActual, esProspecto,
  requiereAutorizacionCliente = true, operacion = {},
  puedeAltaCliente = false, tieneOportunidad = false, autorizacionInterna = {}, fiscalPendiente = false,
  faltaTarifaMaritima = false,
}: AccionesProps) {
  const { tieneEmbarquesVinculados = false, handoverPendiente } = operacion;
  const base = accionesCotizacionPermitidas(estado, total, rol, { creadaPor, usuarioActual }, requiereAutorizacionCliente);
  // Fase 3b: un prospecto no sale de borrador; primero se da de alta como cliente.
  const frenada = estaFrenada(estado, autorizacionInterna, esProspecto, fiscalPendiente, faltaTarifaMaritima);
  const acciones = { ...base, enviar: base.enviar && !frenada, aceptar: base.aceptar && !frenada };
  const visibilidad = visibilidadAcciones({
    estado,
    esProspecto,
    tieneEmbarquesVinculados,
    puedeAceptar: acciones.aceptar,
    puedeRechazar: acciones.rechazar,
    puedeAltaCliente,
    tieneOportunidad,
    tieneVenta: Number(total) > 0,
    puedeCrearEmbarque: acciones.crearEmbarque && !fiscalPendiente && !handoverPendiente,
    puedeRecotizar: hasRole(APROBAR_TARIFA_COTIZACION, rol),
  });

  return { acciones, visibilidad };
}

function AutorizacionEnCaptura({ cotizacionId, estado, rol, total, autorizacionInterna = {} }:
  Pick<AccionesProps, "cotizacionId" | "estado" | "rol" | "total" | "autorizacionInterna">) {
  const { clienteEspecial = false, autorizadaAt = null, autorizacionSolicitadaAt = null,
    margenAutorizado = null } = autorizacionInterna;
  if (clienteEspecial) return (
    <span className="text-body-sm text-muted-foreground">Cliente especial: no requiere autorización</span>
  );
  return (
    <AutorizacionCotizacion cotizacionId={cotizacionId} estado={estado} autorizadaAt={autorizadaAt}
      solicitadaAt={autorizacionSolicitadaAt} margenAutorizado={margenAutorizado}
      puedeSolicitar={puedeEscribirCotizaciones(rol)} puedeAutorizar={esAutorizadorCotizacion(rol)}
      tieneTotal={Number(total) > 0} />
  );
}
