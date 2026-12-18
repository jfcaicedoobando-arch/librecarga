import { fechaVigenciaCarga, tarifaCotizable } from "@/lib/date/fechaVigenciaCarga";
import { useState } from "react";
import { Plus } from "lucide-react";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { NuevaTarifaMultimodoDialog, TarifaForm } from "@/features/costeo";
import { NuevaTarifaAlmacenajeDialog } from "@/features/almacenaje";
import { iataDeEtiqueta, textoEscalas } from "@/features/crm/services/pricing/tarifasAereasSugeridas";
import type { TarifaRespuestaRow } from "@/features/crm/services/pricing/tarifasRespuesta";
import { formatCurrency } from "@/lib/formatters/numbers";
import { formatDate } from "@/lib/formatters/dates";
import { NotasTarifa } from "./NotasTarifa";
import { DesgloseRecargos } from "./DesgloseRecargos";

interface Props {
  solicitudId: string;
  fechaCarga?: string | null;
  fechaAlmacenaje?: string | null;
  editable: boolean;
  hayOpcionesViejas: boolean;
  tarifas: TarifaRespuestaRow[];
  isLoading: boolean;
  isError: boolean;
  isFetching?: boolean;
  onSaved: () => void;
  onCotizar?: (tarifaId: string) => void;
  aereo?: { pol: string | null; pod: string | null };
  terrestre?: { submodalidad: string | null; origen: string | null; destino: string | null; tipoUnidad: string | null };
  almacenaje?: boolean;
  incluyeAlmacenaje?: boolean;
  seleccionadas?: ReadonlySet<string>;
}

const carta = (v: boolean | null) => (v === true ? "Sí" : v === false ? "No" : "—");
const moneda = (n: number, m: string) => formatCurrency(Number(n) || 0, m || "USD");

function AccionCotizarRespuesta({ tarifaId, onCotizar, etiqueta }: { tarifaId: string; onCotizar?: Props["onCotizar"]; etiqueta: string }) {
  if (!onCotizar) return null;
  return <div className="col-span-2 md:col-span-4"><Button size="sm" onClick={() => onCotizar(tarifaId)}>{etiqueta}</Button></div>;
}

function DatosAlmacenaje({ t }: { t: TarifaRespuestaRow }) {
  return <>
    <div><span className="text-muted-foreground">Almacén: </span>{t.proveedor?.nombre ?? "—"}</div>
    <div><span className="text-muted-foreground">Tarifa: </span>{moneda(t.flete_base, t.moneda)} / {t.almacenaje_unidad_cobro} / {t.almacenaje_periodicidad}</div>
    <div><span className="text-muted-foreground">Mínimo: </span>{t.minimo == null ? "—" : moneda(t.minimo, t.moneda)}</div>
    <div><span className="text-muted-foreground">Vigente hasta: </span>{t.vigente_hasta ? formatDate(t.vigente_hasta) : "—"}</div>
  </>;
}

const texto = (valor: string | null | undefined) => valor || "—";
const primerTexto = (...valores: Array<string | null | undefined>) => valores.find((v) => Boolean(v)) || "—";

function renglonesTransporte(t: TarifaRespuestaRow): Array<[string, string]> {
  const ruta = `${texto(t.ruta?.origen?.name)} → ${texto(t.ruta?.destino?.name)}`;
  const filas: Array<[string, string]> = [
    ["Agente", texto(t.agente?.nombre)],
    ["Carrier", primerTexto(t.naviera?.name, t.aerolinea)],
  ];
  if (t.unidad_flete === "kg") filas.push(["Vuelo", textoEscalas(t.escalas)]);
  filas.push(
    ["Ruta", ruta],
    ["Contenedor", texto(t.tipo?.code)],
    ["Flete", `${moneda(t.flete_base, t.moneda)} ${texto(t.unidad_flete)}`],
    ["Tránsito", t.transit_time_dias == null ? "—" : `${t.transit_time_dias} días`],
    ["Carta garantía", carta(t.carta_garantia)],
    ["Vigente hasta", t.vigente_hasta ? formatDate(t.vigente_hasta) : "—"],
  );
  return filas;
}

function DatosTransporte({ t }: { t: TarifaRespuestaRow }) {
  return <>{renglonesTransporte(t).map(([label, valor]) => <div key={label}><span className="text-muted-foreground">{label}: </span>{valor}</div>)}</>;
}

function FilaTarifa({ t, n, fecha, fechaAlmacenaje, onCotizar, seleccionada, combinada }: {
  t: TarifaRespuestaRow; n: number; fecha: string; fechaAlmacenaje: string; onCotizar?: Props["onCotizar"]; seleccionada: boolean; combinada: boolean;
}) {
  const esAlmacenaje = t.modo === "Almacenaje";
  const cubreFecha = tarifaCotizable(t, esAlmacenaje ? fechaAlmacenaje : fecha);
  const etiqueta = combinada ? (esAlmacenaje ? "Elegir almacenaje" : "Elegir transporte") : "Cotizar con esta opción";
  return (
    <Card>
      <CardContent className="grid grid-cols-2 gap-2 p-4 text-body-sm md:grid-cols-4">
        <div className="col-span-2 flex items-center gap-2 font-medium md:col-span-4">
          Opción {n}{esAlmacenaje ? " · Almacenaje" : ""}
          {seleccionada && <Badge variant="success">Seleccionada</Badge>}
        </div>
        {esAlmacenaje ? <DatosAlmacenaje t={t} /> : <DatosTransporte t={t} />}
        <DesgloseRecargos recargos={t.recargos} />
        <NotasTarifa notas={t.notas} />
        {onCotizar && !cubreFecha
          ? <p className="col-span-2 text-body-sm md:col-span-4">La tarifa no cubre la fecha de carga. Elige otra opción.</p>
          : <AccionCotizarRespuesta tarifaId={t.id} onCotizar={onCotizar} etiqueta={etiqueta} />}
      </CardContent>
    </Card>
  );
}

function AltaTransporte({ solicitudId, onSaved, aereo, terrestre, onOpenChange }: Pick<Props, "solicitudId" | "onSaved" | "aereo" | "terrestre"> & { onOpenChange: (open: boolean) => void }) {
  if (aereo) return <NuevaTarifaMultimodoDialog open onOpenChange={onOpenChange} onSaved={onSaved}
    inicial={{ solicitud_pricing_id: solicitudId, origen: iataDeEtiqueta(aereo.pol) ?? "", destino: iataDeEtiqueta(aereo.pod) ?? "" }} />;
  if (terrestre) return <NuevaTarifaMultimodoDialog open onOpenChange={onOpenChange} onSaved={onSaved}
    inicial={{ modo: "Terrestre", solicitud_pricing_id: solicitudId, submodalidad: terrestre.submodalidad ?? "",
      origen: terrestre.origen ?? "", destino: terrestre.destino ?? "", tipo_unidad: terrestre.tipoUnidad ?? "" }} />;
  return <TarifaForm open onOpenChange={onOpenChange} onSaved={onSaved}
    initial={{ solicitud_pricing_id: solicitudId, carta_garantia: null, unidad_flete: null }} />;
}

function BotonesAltaRespuesta({ editable, almacenaje, incluyeAlmacenaje, onTransporte, onAlmacenaje }: {
  editable: boolean; almacenaje?: boolean; incluyeAlmacenaje?: boolean; onTransporte: () => void; onAlmacenaje: () => void;
}) {
  if (!editable) return null;
  return <div className="flex flex-wrap gap-2">
    {(!almacenaje || incluyeAlmacenaje) && <Button variant="outline" onClick={onTransporte}><Plus className="mr-1 size-4" /> Agregar tarifa{incluyeAlmacenaje ? " de transporte" : ""}</Button>}
    {(almacenaje || incluyeAlmacenaje) && <Button variant="outline" onClick={onAlmacenaje}><Plus className="mr-1 size-4" /> Agregar tarifa de almacenaje</Button>}
  </div>;
}

export function TarifasRespuestaPricing(props: Props) {
  const { solicitudId, fechaCarga, fechaAlmacenaje, editable, hayOpcionesViejas, tarifas, isLoading, isError, isFetching,
    onSaved, onCotizar, aereo, terrestre, almacenaje, incluyeAlmacenaje, seleccionadas } = props;
  const [alta, setAlta] = useState<"transporte" | "almacenaje" | null>(null);
  const fecha = fechaVigenciaCarga(fechaCarga);
  const fechaAlm = fechaVigenciaCarga(fechaAlmacenaje ?? fechaCarga);
  const abrirTransporte = () => setAlta("transporte");
  const abrirAlmacenaje = () => setAlta("almacenaje");

  return (
    <div className="space-y-3">
      {tarifas.map((t, i) => <FilaTarifa key={t.id} t={t} n={i + 1} fecha={fecha} fechaAlmacenaje={fechaAlm}
        onCotizar={onCotizar} seleccionada={seleccionadas?.has(t.id) ?? false} combinada={Boolean(incluyeAlmacenaje)} />)}
      {isLoading && <p role="status" className="text-body-sm text-muted-foreground">Cargando tarifas de respuesta…</p>}
      {isError && <ErrorStateInline title="No se pudieron cargar las tarifas de respuesta" message="Reintenta para ver las opciones de Pricing."
        onRetry={onSaved} retrying={isFetching} />}
      {tarifas.length === 0 && !hayOpcionesViejas && !editable && !isLoading && !isError && <p className="text-body-sm text-muted-foreground">Pricing aún no agrega tarifas.</p>}
      <BotonesAltaRespuesta editable={editable} almacenaje={almacenaje} incluyeAlmacenaje={incluyeAlmacenaje}
        onTransporte={abrirTransporte} onAlmacenaje={abrirAlmacenaje} />
      {alta === "transporte" && <AltaTransporte solicitudId={solicitudId} onSaved={onSaved} aereo={aereo} terrestre={terrestre}
        onOpenChange={(open) => { if (!open) setAlta(null); }} />}
      {alta === "almacenaje" && <NuevaTarifaAlmacenajeDialog open solicitudId={solicitudId} onSaved={onSaved}
        onOpenChange={(open) => { if (!open) setAlta(null); }} />}
    </div>
  );
}
