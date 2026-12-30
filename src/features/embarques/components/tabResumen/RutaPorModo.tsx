import { DetailRow } from "../DetailRow";
import type { EmbarqueRow } from "@/features/embarques/hooks";
import { useContenedoresEmbarque } from "@/features/embarques/hooks";
import { useTiposContenedor } from "@/features/catalogos/hooks/useTiposContenedor";
import { resolveTipoContenedorNombre } from "@/lib/domain/tipoContenedor";
import { DatosTerrestresCotizados } from "./DatosTerrestresCotizados";

const PLACEHOLDER = "—";

function ResumenContenedores({
  embarqueId,
  fallbackTipo,
}: {
  embarqueId: string;
  fallbackTipo: string;
}) {
  const { data: contenedores = [] } = useContenedoresEmbarque(embarqueId);
  const { data: tipos = [] } = useTiposContenedor();
  // R219-UI-02: cada contenedor puede guardar el UUID del catálogo; se resuelve
  // por hijo para no mostrar identificadores crudos al operador. El tipo del
  // embarque sólo se usa cuando el hijo NO tiene tipo propio: nunca se le
  // atribuye a un hijo con tipo no resuelto el tipo de otro.
  const nombreTipo = (raw: string | null | undefined) => {
    const propio = (raw ?? "").trim();
    if (!propio) return fallbackTipo || PLACEHOLDER;
    return resolveTipoContenedorNombre(propio, tipos, "") || PLACEHOLDER;
  };

  if (contenedores.length === 0) return <span>{PLACEHOLDER}</span>;
  if (contenedores.length === 1) {
    const c = contenedores[0];
    return <span><span className="font-mono">{c.numero_contenedor || PLACEHOLDER}</span> ({nombreTipo(c.tipo_contenedor)})</span>;
  }
  const conteos = new Map<string, number>();
  for (const c of contenedores) {
    conteos.set(nombreTipo(c.tipo_contenedor), (conteos.get(nombreTipo(c.tipo_contenedor)) ?? 0) + 1);
  }
  const resumen = Array.from(conteos.entries())
    .map(([tipo, n]) => `${n} × ${tipo}`)
    .join(" · ");
  return <span>{resumen}</span>;
}

export function RutaMaritimo({ e }: { e: EmbarqueRow }) {
  const { data: tipos = [] } = useTiposContenedor();
  const tipoNombre = resolveTipoContenedorNombre(e.tipo_contenedor, tipos, PLACEHOLDER);
  return (
    <>
      <DetailRow label="Puerto de origen" value={e.puerto_origen || PLACEHOLDER} />
      <DetailRow label="Puerto de destino" value={e.puerto_destino || PLACEHOLDER} />
      <DetailRow label="Naviera" value={e.naviera || PLACEHOLDER} />
      <DetailRow label="BL Master" value={e.bl_master ? <span className="font-mono">{e.bl_master}</span> : PLACEHOLDER} />
      <DetailRow label="BL House" value={e.bl_house ? <span className="font-mono">{e.bl_house}</span> : PLACEHOLDER} />
      <DetailRow label="Servicio" value={e.tipo_servicio || PLACEHOLDER} />
      <DetailRow label="Buque / Viaje" value={[e.buque, e.viaje].filter(Boolean).join(" ") || PLACEHOLDER} />
      <DetailRow
        label="Contenedores"
        value={<ResumenContenedores embarqueId={e.id} fallbackTipo={tipoNombre} />}
      />
    </>
  );
}

export function RutaAereo({ e }: { e: EmbarqueRow }) {
  return (
    <>
      <DetailRow label="Aeropuerto Origen" value={e.aeropuerto_origen || PLACEHOLDER} />
      <DetailRow label="Aeropuerto Destino" value={e.aeropuerto_destino || PLACEHOLDER} />
      <DetailRow label="Aerolínea" value={e.aerolinea || PLACEHOLDER} />
      <DetailRow label="MAWB" value={e.mawb ? <span className="font-mono">{e.mawb}</span> : PLACEHOLDER} />
      <DetailRow label="HAWB" value={e.hawb ? <span className="font-mono">{e.hawb}</span> : PLACEHOLDER} />
    </>
  );
}

export function RutaTerrestre({ e }: { e: EmbarqueRow }) {
  return (
    <>
      <DetailRow label="Ciudad Origen" value={e.ciudad_origen || PLACEHOLDER} />
      <DetailRow label="Ciudad Destino" value={e.ciudad_destino || PLACEHOLDER} />
      <DetailRow label="Transportista" value={e.transportista || PLACEHOLDER} />
      <DetailRow label="Carta Porte" value={e.carta_porte ? <span className="font-mono">{e.carta_porte}</span> : PLACEHOLDER} />
      {e.cotizacion_id && <DatosTerrestresCotizados cotizacionId={e.cotizacion_id} />}
    </>
  );
}
