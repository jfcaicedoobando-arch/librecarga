import { useNavigate } from "react-router";
import { Plus } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatDate, formatNumber } from "@/lib/formatters";
import { DetailRow } from "../DetailRow";
import { ResponsableOperativoField } from "./ResponsableOperativoField";
import { FechaConOriginal } from "./FechaConOriginal";
import { RutaMaritimo, RutaAereo, RutaTerrestre } from "./RutaPorModo";
import type { EmbarqueRow } from "@/features/embarques/hooks";
import { useDestinoEdicionEmbarque } from "../../hooks/useNavegacionEdicionEmbarque";

const PLACEHOLDER = "—";


export function DatosGeneralesCard({ embarque }: { embarque: EmbarqueRow }) {
  return (
    <Card>
      <CardHeader className="pb-3"><CardTitle>Datos generales</CardTitle></CardHeader>
      <CardContent className="space-y-2 text-body">
        <DetailRow label="Tipo" value={embarque.tipo} />
        <DetailRow
          label="Incoterm"
          value={
            <span className="inline-flex items-center gap-2">
              {embarque.incoterm}
              {(embarque.incoterm === "CIF" || embarque.incoterm === "CIP") && (
                <span
                  className="inline-flex items-center rounded-full bg-primary/10 px-2 py-0.5 text-2xs font-medium text-primary"
                  title="Flete y seguro pagados por el shipper en origen"
                >
                  Flete + seguro en origen
                </span>
              )}
              {(embarque.incoterm === "CFR" ||
                embarque.incoterm === "CPT" ||
                embarque.incoterm === "DAP" ||
                embarque.incoterm === "DDP" ||
                embarque.incoterm === "DPU" ||
                embarque.incoterm === "DAT") && (
                <span
                  className="inline-flex items-center rounded-full bg-primary/10 px-2 py-0.5 text-2xs font-medium text-primary"
                  title="Flete pagado por el shipper en origen"
                >
                  Flete en origen
                </span>
              )}
            </span>
          }
        />
        <DetailRow label="Mercancía" value={embarque.descripcion_mercancia?.trim() || PLACEHOLDER} />
        <DetailRow label="Peso" value={formatNumber(Number(embarque.peso_kg), { suffix: "kg" })} />
        <DetailRow label="Volumen" value={formatNumber(Number(embarque.volumen_m3), { decimals: 2, suffix: "m³" })} />
        <DetailRow label="Piezas" value={formatNumber(embarque.piezas)} />
        <ResponsableOperativoField embarque={embarque} />
      </CardContent>
    </Card>
  );
}

const ESTADOS_PERMITEN_CAPTURA_ETD_ETA = new Set(["Confirmado", "En Tránsito"]);

function BotonCapturarFecha({
  campo,
  embarqueId,
}: {
  campo: "ETD" | "ETA";
  embarqueId: string;
}) {
  const navigate = useNavigate();
  const edicion = useDestinoEdicionEmbarque(embarqueId);
  return (
    <Button
      type="button"
      variant="link"
      size="sm"
      className="h-auto p-0 text-body-sm font-normal text-primary hover:no-underline"
      onClick={() => navigate(edicion.to, { state: edicion.state })}
    >
      <Plus className="h-3 w-3 mr-1" /> Capturar {campo}
    </Button>
  );
}

function BannerCaptureFechas({ embarqueId }: { embarqueId: string }) {
  const navigate = useNavigate();
  const edicion = useDestinoEdicionEmbarque(embarqueId);
  return (
    <div className="flex items-center justify-between gap-2 rounded-md border border-dashed border-primary/40 bg-primary/5 px-3 py-2 text-body-sm">
      <span className="text-muted-foreground">
        ETD y ETA sin capturar
      </span>
      <Button
        type="button"
        variant="link"
        size="sm"
        className="h-auto p-0 text-body-sm font-medium text-primary hover:no-underline"
        onClick={() => navigate(edicion.to, { state: edicion.state })}
      >
        Capturar fechas
      </Button>
    </div>
  );
}

export function RutaTransporteCard({ embarque }: { embarque: EmbarqueRow }) {
  const orig = embarque as Partial<{ etd_original: string | null; eta_original: string | null }>;
  const permiteCaptura = ESTADOS_PERMITEN_CAPTURA_ETD_ETA.has(embarque.estado);
  const faltaETD = !embarque.etd;
  const faltaETA = !embarque.eta;
  const faltanAmbas = permiteCaptura && faltaETD && faltaETA;

  return (
    <Card>
      <CardHeader className="pb-3"><CardTitle>Ruta y transporte</CardTitle></CardHeader>
      <CardContent className="space-y-2 text-body">
        {embarque.modo === 'Marítimo' && <RutaMaritimo e={embarque} />}
        {embarque.modo === 'Aéreo' && <RutaAereo e={embarque} />}
        {embarque.modo === 'Terrestre' && <RutaTerrestre e={embarque} />}

        {faltanAmbas ? (
          <BannerCaptureFechas embarqueId={embarque.id} />
        ) : (
          <>
            <DetailRow
              label="ETD"
              value={
                faltaETD && permiteCaptura
                  ? <BotonCapturarFecha campo="ETD" embarqueId={embarque.id} />
                  : <FechaConOriginal actual={embarque.etd} original={orig.etd_original} />
              }
            />
            <DetailRow
              label="ETA"
              value={
                faltaETA && permiteCaptura
                  ? <BotonCapturarFecha campo="ETA" embarqueId={embarque.id} />
                  : <FechaConOriginal actual={embarque.eta} original={orig.eta_original} />
              }
            />
          </>
        )}

        {embarque.fecha_llegada_real && (
          <DetailRow label="Llegada Real" value={formatDate(embarque.fecha_llegada_real)} />
        )}
      </CardContent>
    </Card>
  );
}
