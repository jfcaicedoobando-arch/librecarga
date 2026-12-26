import { z } from "zod";
import { decimalPersistido as decimal } from "@/lib/financial/decimalPersistido";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { DimensionLCL, DimensionAerea } from "@/features/cotizacion/hooks";
import { itemsBanderasAereas, type BanderasAereas } from "@/features/cotizacion/domain/banderasAereas";
import { itemEscalas } from "@/features/cotizacion/domain/escalasVuelo";
import { useEscalasTarifa } from "@/features/cotizacion/hooks/useEscalasTarifa";
import { pesoTasable } from "@/features/costeo/domain/tarifaPorPeso";
import { formatNumber } from "@/lib/formatters";
import { MercanciaInfoGrid } from "./seccionMercancia/MercanciaInfoGrid";
import { DimensionesLCLTable } from "./seccionMercancia/DimensionesLCLTable";
import { DimensionesAereasTable } from "./seccionMercancia/DimensionesAereasTable";

interface Props {
  cotizacion: {
    modo: string;
    tipo_embarque: string;
    tipo_contenedor: string | null;
    tipo_peso: string;
    tipo_carga: string;
    sector_economico: string;
    descripcion_mercancia: string;
    descripcion_adicional: string;
    peso_kg: number;
    peso_fisico_kg?: number | null;
    volumen_m3: number;
    piezas: number;
    msds_archivo: string | null;
    dimensiones_lcl: unknown;
    dimensiones_aereas: unknown;
    tarifa_id?: string | null;
  } & Partial<BanderasAereas>;
}

function MedidasAereasGuardadas({ cotizacion, conDimensiones }: { cotizacion: Props["cotizacion"]; conDimensiones: boolean }) {
  const fisico = cotizacion.peso_fisico_kg;
  const cbm = cotizacion.volumen_m3;
  const tasable = fisico != null && fisico > 0 && cbm > 0 ? pesoTasable(fisico, cbm) : null;
  // peso_kg guarda el peso volumétrico histórico del modo aéreo.
  const medidas: Array<[string, number | null | undefined, string]> = conDimensiones ? [] : [
    ["Peso físico", fisico, "kg"],
    ["Peso volumétrico", cotizacion.peso_kg, "kg"],
    ["Volumen total", cbm, "m³"],
  ];
  medidas.push(["Peso tasable", tasable, "kg"]);
  const disponibles = medidas.filter(([, valor]) => valor != null && Number.isFinite(valor) && valor > 0);
  if (!disponibles.length) return null;
  return (
    <dl className="grid grid-cols-2 gap-4 text-body md:grid-cols-4">
      {disponibles.map(([nombre, valor, sufijo]) => <div key={nombre}>
        <dt className="text-muted-foreground">{nombre}</dt>
        <dd className="font-medium tabular-nums">{formatNumber(valor, { maximumFractionDigits: 3, suffix: sufijo })}</dd>
      </div>)}
    </dl>
  );
}

function CondicionesAereasGuardadas({ cotizacion }: { cotizacion: Props["cotizacion"] }) {
  const escalas = useEscalasTarifa(cotizacion.tarifa_id, true);
  const banderas = [...itemEscalas(escalas), ...itemsBanderasAereas({
    baterias_litio: cotizacion.baterias_litio ?? null,
    known_shipper: cotizacion.known_shipper ?? null,
    tipo_aeronave: cotizacion.tipo_aeronave ?? null,
  })];
  if (!banderas.length) return null;
  return (
    <dl aria-label="Condiciones de transporte aéreo" className="grid grid-cols-2 gap-4 text-body md:grid-cols-4">
      {banderas.map(([etiqueta, valor]) => <div key={etiqueta}>
        <dt className="text-muted-foreground">{etiqueta}</dt>
        <dd className="font-medium">{valor}</dd>
      </div>)}
    </dl>
  );
}

const bulto = z.object({ piezas: decimal, ancho_cm: decimal, alto_cm: decimal, largo_cm: decimal });
const lcl = bulto.extend({ volumen_m3: decimal }).array();
const aerea = bulto.extend({ peso_volumetrico_kg: decimal }).array();

export default function SeccionMercanciaCotizacionDetalle({ cotizacion }: Props) {
  const esMaritimo = cotizacion.modo === 'Marítimo';
  const esAereo = cotizacion.modo === 'Aéreo';
  const esLCL = esMaritimo && cotizacion.tipo_embarque === 'LCL';
  const dimensiones: DimensionLCL[] = lcl.safeParse(cotizacion.dimensiones_lcl).data ?? [];
  const dimensionesAereas: DimensionAerea[] = aerea.safeParse(cotizacion.dimensiones_aereas).data ?? [];

  return (
    <Card>
      <CardHeader><CardTitle>Mercancía</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <MercanciaInfoGrid cotizacion={cotizacion} />

        {cotizacion.descripcion_mercancia?.trim()
          && cotizacion.descripcion_mercancia !== cotizacion.sector_economico && (
          <div className="text-body">
            <span className="text-muted-foreground">Descripción de la mercancía</span>
            <p className="font-medium whitespace-pre-wrap break-words">{cotizacion.descripcion_mercancia}</p>
          </div>
        )}

        {cotizacion.descripcion_adicional
          && cotizacion.descripcion_adicional !== cotizacion.descripcion_mercancia && (
          <div className="text-body">
            <span className="text-muted-foreground">Descripción adicional</span>
            <p className="font-medium whitespace-pre-wrap">{cotizacion.descripcion_adicional}</p>
          </div>
        )}

        {esLCL && dimensiones.length > 0 && (
          <DimensionesLCLTable dimensiones={dimensiones} totalPiezas={cotizacion.piezas} volumenTotal={cotizacion.volumen_m3} />
        )}

        {esAereo && dimensionesAereas.length > 0 && (
          <DimensionesAereasTable dimensiones={dimensionesAereas} totalPiezas={cotizacion.piezas} pesoFisico={cotizacion.peso_fisico_kg} />
        )}
        {esAereo && <MedidasAereasGuardadas cotizacion={cotizacion} conDimensiones={dimensionesAereas.length > 0} />}
        {esAereo && <CondicionesAereasGuardadas cotizacion={cotizacion} />}
      </CardContent>
    </Card>
  );
}
