/**
 * Cuerpo de pasos del wizard de cotización — extraído de CotizacionWizardLayout.tsx
 * para cumplir Power of 10 (≤200 líneas).
 *
 * P16 (perf 2026-07-25): reemplazados los 8 `form.watch()` globales por
 * `useWatch` por campo para evitar re-renders del wizard completo al teclear.
 */
import { VincularVentasHeredadas } from "./VincularVentasHeredadas";
import { RecuperarConceptosDesdeCostos } from "./RecuperarConceptosDesdeCostos";
import { Info } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useWatch } from "react-hook-form";
import { resumenCargaLcl } from "@/lib/domain/resumenCargaLcl";

import SeccionConceptosVentaCotizacion from "@/features/cotizacion/components/SeccionConceptosVentaCotizacion";
import SeccionCostosInternosPLUnificado from "@/features/cotizacion/components/SeccionCostosInternosPLUnificado";
import { useEscalasTarifa } from "@/features/cotizacion/hooks/useEscalasTarifa";
import PasoResumenCotizacion from "@/features/cotizacion/components/PasoResumenCotizacion";
import PasoDatosGenerales from "@/features/cotizacion/components/wizard/PasoDatosGenerales";
import Paso1ProgressSidebar from "@/features/cotizacion/components/wizard/Paso1ProgressSidebar";
import { SinDesgloseBanner } from "@/features/cotizacion/components/SinDesgloseBanner";
import { TipoCambioCotizacionCard } from "@/features/cotizacion/components/wizard/TipoCambioCotizacionCard";
import { monedaObjetivoCotizacion, requiereTipoCambioCotizacion } from "@/features/cotizacion/domain/mezclaMonedas";
import { useCostosAutoSync } from "@/features/cotizacion/hooks/wizard/useCostosAutoSync";
import { VistaFiscalCotizacion } from "./VistaFiscalCotizacion";
import type { EstadoCatalogoClientes } from "../seccionDestinatario/EstadoConsultaClientes";

type WizardForm = ReturnType<typeof import("@/features/cotizacion/hooks").useCotizacionWizardForm>;

interface Props {
  w: WizardForm;
  clientes: { id: string; nombre: string }[];
  catalogoClientes?: EstadoCatalogoClientes;
  esMaritimo: boolean;
  sinDesgloseFlag: boolean;
  irACargarCostos: () => void;
  bloqueado?: boolean;
}

export function CotizacionWizardSteps({ w, clientes, catalogoClientes, esMaritimo, sinDesgloseFlag, irACargarCostos, bloqueado }: Props) {
  const costosAuto = useCostosAutoSync({
    filas: w.costosInternos,
    setFilas: w.setCostosInternos,
    precargar: w.currentStep === 2,
    onDesajusteChange: w.setCostosDesajuste,
  });
  if (w.currentStep === 1) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-[14rem_1fr] gap-6">
        <Paso1ProgressSidebar esMaritimo={esMaritimo} />
        <div className="space-y-6 min-w-0">
          <PasoDatosGenerales w={w} clientes={clientes} catalogoClientes={catalogoClientes} onTarifaAplicada={costosAuto.cargarTarifaElegida} />
        </div>
      </div>
    );
  }

  // Un solo marco: los pasos 2-4 ya no se encajonan en un contenedor más
  // angosto que el paso 1; el ancho lo fija `WizardShell` (max-w-6xl).
  // v13.823.286: la barra de totales se movió al pie del wizard, así que ya no
  // hace falta reservar aire extra abajo para que no tape el contenido.
  return (
    <div className="space-y-6">

      {w.currentStep === 2 && (
        <SeccionCostosInternosPLUnificado
          tipo="local"
          filas={w.costosInternos}
          setFilas={w.setCostosInternos}
          sincronizacion={costosAuto}
        />
      )}

      {w.currentStep === 3 && <PasoVenta w={w} sinDesgloseFlag={sinDesgloseFlag} irACargarCostos={irACargarCostos} />}
      {w.currentStep === 4 && <PasoResumen w={w} sinDesgloseFlag={sinDesgloseFlag} irACargarCostos={irACargarCostos} bloqueado={bloqueado} />}
    </div>
  );
}

type PropsVenta = Pick<Props, "w" | "sinDesgloseFlag" | "irACargarCostos">;

function PasoVenta({ w, sinDesgloseFlag, irACargarCostos }: PropsVenta) {
  const control = w.form.control;
  const clienteId = useWatch({ control, name: "clienteId" }) || null;
  const pricingSolicitudId = useWatch({ control, name: "pricingSolicitudId" });
  const monedaCrm = useWatch({ control, name: "monedaCrm" });
  const tarifaId = useWatch({ control, name: "tarifaId" });
  const monedaElegida = useWatch({ control, name: "monedaTarifa" });
  const monedaTarifa = tarifaId && !pricingSolicitudId ? monedaElegida : null;
  const monedaCanonica = monedaObjetivoCotizacion(tarifaId, monedaElegida, pricingSolicitudId, monedaCrm);
  const requiereTipoCambio = requiereTipoCambioCotizacion(w.conceptosUSD, w.conceptosMXN, monedaCanonica, monedaTarifa, w.costosInternos);
  const conceptosVenta = [...w.conceptosUSD, ...w.conceptosMXN];

  return (
    <>
      {sinDesgloseFlag && <SinDesgloseBanner onCargarCostos={irACargarCostos} />}
      <RecuperarConceptosDesdeCostos esEdicion={w.isEditMode} pricingSolicitudId={pricingSolicitudId}
          origenesConfirmados={w.origenesCostosConfirmados} onIrACostos={() => w.setCurrentStep(2)} costos={w.costosInternos} ventas={conceptosVenta} tasaIva={w.tasaIva}
          onPreparar={ventas => {
            w.setConceptosUSD(ventas.filter(v => v.moneda === "USD"));
            w.setConceptosMXN(ventas.filter(v => v.moneda === "MXN"));
          }} />
      <VincularVentasHeredadas costos={w.costosInternos} ventas={conceptosVenta} tasaIva={w.tasaIva}
        onVincular={(costos, ventas) => {
          w.setCostosInternos(costos);
          w.setConceptosUSD(ventas.filter(v => v.moneda === "USD"));
          w.setConceptosMXN(ventas.filter(v => v.moneda === "MXN"));
        }} />
      {w.costosPreLlenados && !sinDesgloseFlag && (
        <Alert variant="info">
          <Info className="h-4 w-4" />
          <AlertDescription>
            Las partidas vinculadas se actualizan desde Costos y utilidad. Se conservan tus conceptos manuales. Si cambias de producto, revisa el IVA del catálogo.
          </AlertDescription>
        </Alert>
      )}

      {requiereTipoCambio && (
        <TipoCambioCotizacionCard value={w.tipoCambioUsd} onChange={w.setTipoCambioUsd} monedaCanonica={monedaCanonica} />
      )}
      <VistaFiscalCotizacion clienteId={clienteId} cotizacionId={w.cotizacionId} conceptos={conceptosVenta}>
        {(resumenFiscal) => <SeccionConceptosVentaCotizacion
        conceptosUSD={w.conceptosUSD}
        conceptosMXN={w.conceptosMXN}
        actualizarConceptoUSD={(i, c, v) => w.actualizarConcepto("USD", i, c, v)}
        actualizarConceptoMXN={(i, c, v) => w.actualizarConcepto("MXN", i, c, v)}
        agregarConceptoUSD={() => w.agregarConcepto("USD")}
        agregarConceptoMXN={() => w.agregarConcepto("MXN")}
        agregarConceptoPrefill={w.agregarConceptoPrefill}
        eliminarConceptoUSD={(i) => w.eliminarConcepto("USD", i)}
        eliminarConceptoMXN={(i) => w.eliminarConcepto("MXN", i)}
        totalUSD={w.totalUSD}
        subtotalMXN={w.subtotalMXN}
        ivaMXN={w.ivaMXN}
        totalMXN={w.totalMXN}
        resumenFiscal={resumenFiscal}
        />}
      </VistaFiscalCotizacion>
    </>
  );
}

function PasoResumen({ w, sinDesgloseFlag, irACargarCostos, bloqueado }: PropsVenta & Pick<Props, "bloqueado">) {
  const control = w.form.control;
  const clienteId = useWatch({ control, name: "clienteId" }) || null;
  const esProspecto = useWatch({ control, name: "esProspecto" });
  const prospectoEmpresa = useWatch({ control, name: "prospectoEmpresa" });
  const origen = useWatch({ control, name: "origen" });
  const destino = useWatch({ control, name: "destino" });
  const numContenedores = useWatch({ control, name: "numContenedores" });
  const tipoEmbarque = useWatch({ control, name: "tipoEmbarque" });
  const dimensionesLCL = useWatch({ control, name: "dimensionesLCL" });
  const pesoKg = useWatch({ control, name: "pesoKg" });
  const modo = useWatch({ control, name: "modo" });
  const banderasAereas = useWatch({ control, name: "banderasAereas" });
  const incoterm = useWatch({ control, name: "incoterm" });
  const tipo = useWatch({ control, name: "tipo" });
  const tarifaId = useWatch({ control, name: "tarifaId" });
  const escalas = useEscalasTarifa(tarifaId, modo === "Aéreo");
  const conceptosVenta = [...w.conceptosUSD, ...w.conceptosMXN];

  return (
    <>
      {sinDesgloseFlag && <SinDesgloseBanner onCargarCostos={irACargarCostos} />}
      <VistaFiscalCotizacion clienteId={clienteId} cotizacionId={w.cotizacionId} conceptos={conceptosVenta}>
        {(resumenFiscal) => <PasoResumenCotizacion
        conceptosVenta={conceptosVenta}
        plUSD={w.plUSD}
        plMXN={w.plMXN}
        tieneCostosUSD={w.costosUSD.length > 0}
        tieneCostosMXN={w.costosMXN.length > 0}
        operacion={{
          nombreCliente: esProspecto
            ? prospectoEmpresa
            : (w.clienteSeleccionado?.nombre || "—"),
          origen,
          destino,
          numContenedores,
          cargaLcl: tipoEmbarque === "LCL" ? resumenCargaLcl(dimensionesLCL, pesoKg) : undefined,
          modo,
          incoterm,
          tipo,
          banderasAereas,
          escalas,
        }}
        totales={{ usd: w.totalUSD, mxn: w.totalMXN }}
        esEdicion={w.isEditMode}
        accionesEdicion={{
          editarDatos: () => w.setCurrentStep(1),
          editarConceptos: () => w.setCurrentStep(3),
          bloqueado,
        }}
        resumenFiscal={resumenFiscal}
        />}
      </VistaFiscalCotizacion>
    </>
  );
}
