import { Info, Pencil } from "lucide-react";
import type { ReactNode } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { WizardSection } from "@/components/shared/WizardSection";
import { formatCurrency } from "@/lib/formatters";
import type { ConceptoVentaCotizacion } from "@/features/cotizacion/types";
import { itemsBanderasAereas, type BanderasAereas } from "@/features/cotizacion/domain/banderasAereas";
import { itemEscalas } from "@/features/cotizacion/domain/escalasVuelo";
import ResumenPL from "@/features/cotizacion/components/ResumenPL";
import CargosResumenCotizacion from "@/features/cotizacion/components/CargosResumenCotizacion";

interface TotalesPL {
  totalCosto: number;
  totalVenta: number;
  profit: number;
  porcentaje: number;
}

interface DatosOperacionResumen {
  nombreCliente: string;
  origen: string;
  destino: string;
  numContenedores: number;
  /** LCL: texto de carga consolidada; sustituye a "Contenedores/BLs". */
  cargaLcl?: string;
  modo: string;
  incoterm: string;
  tipo: string;
  /** Aéreo: banderas de la solicitud de Pricing (litio, Known Shipper, PAX/CAO). */
  banderasAereas?: BanderasAereas | null;
  /** Aéreo: escalas de la tarifa ligada (null = directo). */
  escalas?: string[] | null;
}

interface Props {
  conceptosVenta?: ConceptoVentaCotizacion[];
  plUSD: TotalesPL;
  plMXN: TotalesPL;
  tieneCostosUSD: boolean;
  tieneCostosMXN: boolean;
  operacion: DatosOperacionResumen;
  totales: { usd: number; mxn: number };
  resumenFiscal?: ReactNode;
  accionesEdicion?: {
    editarDatos: () => void;
    editarConceptos: () => void;
    bloqueado?: boolean;
  };
  /** Sólo cambia el texto del aviso final (crear borrador vs. guardar cambios). */
  esEdicion?: boolean;
}

const DATO = (label: string, valor: string) => ({ label, valor });

function datosOperacion({
  nombreCliente, origen, destino, numContenedores, cargaLcl, modo, incoterm, tipo, banderasAereas, escalas,
}: DatosOperacionResumen) {
  return [
    DATO("Cliente", nombreCliente || "—"),
    DATO("Ruta", `${origen || "—"} → ${destino || "—"}`),
    ...(modo === "Marítimo"
      ? [cargaLcl !== undefined
        ? DATO("Carga consolidada (LCL)", cargaLcl)
        : DATO("Contenedores/BLs", String(numContenedores))]
      : []),
    DATO("Modo", modo || "—"),
    DATO("Incoterm", incoterm || "—"),
    DATO("Tipo", tipo || "—"),
    ...(modo === "Aéreo" ? itemEscalas(escalas).map(([l, v]) => DATO(l, v)) : []),
    ...(modo === "Aéreo" ? itemsBanderasAereas(banderasAereas).map(([l, v]) => DATO(l, v)) : []),
  ];
}

export default function PasoResumenCotizacion(props: Props) {
  const {
    plUSD, plMXN, tieneCostosUSD, tieneCostosMXN, conceptosVenta, totales,
    resumenFiscal, esEdicion = false, accionesEdicion,
  } = props;
  const datos = datosOperacion(props.operacion);

  return (
    <div className="space-y-6">
      <ResumenPL
        conceptosVenta={conceptosVenta}
        sinCostosRegistrados={!tieneCostosUSD && !tieneCostosMXN}
        totalesUSD={plUSD}
        totalesMXN={plMXN}
        tieneUSD={tieneCostosUSD}
        tieneMXN={tieneCostosMXN}
        mostrarRentabilidadGlobal
        notaPie="El IVA no forma parte de la utilidad"
      />

      <WizardSection
        title="Datos de la operación"
        columns={3}
        actions={accionesEdicion && (
          <Button type="button" variant="outline" size="sm" disabled={accionesEdicion.bloqueado} onClick={accionesEdicion.editarDatos}>
            <Pencil className="size-3.5 mr-1.5" aria-hidden />
            Editar datos
          </Button>
        )}
      >
        {datos.map((d) => (
          <div key={d.label} className="min-w-0">
            <span className="text-body-sm text-muted-foreground">{d.label}</span>
            <p className="text-body font-medium break-words">{d.valor}</p>
          </div>
        ))}
      </WizardSection>

      <CargosResumenCotizacion conceptos={conceptosVenta ?? []} />

      <WizardSection
        title="Totales de la cotización"
        actions={accionesEdicion && (
          <Button type="button" variant="outline" size="sm" disabled={accionesEdicion.bloqueado} onClick={accionesEdicion.editarConceptos}>
            <Pencil className="size-3.5 mr-1.5" aria-hidden />
            Editar conceptos
          </Button>
        )}
      >
        {resumenFiscal ?? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-lg border bg-muted/25 p-3 flex items-center justify-between gap-2">
              <span className="text-body-sm text-muted-foreground">Moneda USD</span>
              <span className="text-body font-semibold tabular-nums">
                Total USD: {formatCurrency(totales.usd, "USD")}
              </span>
            </div>
            <div className="rounded-lg border bg-muted/25 p-3 flex items-center justify-between gap-2">
              <span className="text-body-sm text-muted-foreground">Moneda MXN</span>
              <span className="text-body font-semibold tabular-nums">
                Total MXN (c/IVA): {formatCurrency(totales.mxn, "MXN")}
              </span>
            </div>
          </div>
        )}
      </WizardSection>

      <Alert variant="info">
        <Info className="size-4" aria-hidden />
        <AlertDescription>
          {esEdicion
            ? "Se guardarán los cambios de esta cotización."
            : "La cotización se guardará en estado Borrador."}
        </AlertDescription>
      </Alert>
    </div>
  );
}
