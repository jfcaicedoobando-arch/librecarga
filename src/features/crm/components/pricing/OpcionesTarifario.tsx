import { hoyMx } from "@/lib/date/mx";
/**
 * Opciones del tarifario que coinciden con la solicitud. Elegir una la guarda
 * en la solicitud y la marca respondida sin esperar a Pricing.
 */
import { useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { formatCurrency } from "@/lib/formatters/numbers";
import { formatDate } from "@/lib/formatters/dates";
import { NotasTarifa } from "./NotasTarifa";
import type { CargoTarifario, TarifaTarifario } from "@/features/costeo";
import { useOpcionesTarifario } from "@/features/crm/hooks/useOpcionesTarifario";
import { enTrabajo } from "@/features/crm/services/pricing/estadosPricing";
import type { SolicitudPricingRow } from "@/features/crm/services/pricing/tiposPricing";

function mensajeSinTarifas(estado: string, puedeElegir: boolean) {
  switch (estado) {
    case "borrador": return puedeElegir
      ? "No encontramos una tarifa vigente. Envía la solicitud a Pricing cuando esté completa."
      : "No encontramos una tarifa vigente. La solicitud sigue en borrador.";
    case "enviada": case "asignada": case "en_proceso": case "info_requerida": return "No encontramos una tarifa vigente. La solicitud está en espera de respuesta de Pricing.";
    case "respondida": return "No encontramos una tarifa vigente. Revisa las tarifas de la respuesta.";
    default: return "No encontramos una tarifa vigente.";
  }
}

interface Props {
  solicitud: SolicitudPricingRow;
  puedeElegir: boolean;
  puedeCotizar: boolean;
  tarifasRespondidas?: ReadonlySet<string>;
}

export function OpcionesTarifario({ solicitud: s, puedeElegir, puedeCotizar, tarifasRespondidas }: Props) {
  const { opciones, elegida, esFob, cargosFob, cargosLocales, isLoading, isError, isFetching, reintentar, busy, elegir } = useOpcionesTarifario(s);
  const navigate = useNavigate();
  const irACotizar = (tarifaId: string) => {
    const q = new URLSearchParams({ tarifa: tarifaId, solicitud: s.id });
    if (s.oportunidad_id) q.set("oportunidad", s.oportunidad_id);
    navigate(`/cotizaciones/nueva?${q.toString()}`);
  };
  const cotizar = async (id: string) => {
    if (elegida === id || respondida || await elegir(id)) irACotizar(id);
  };
  // Respondida: las opciones del tarifario siguen visibles junto a las tarifas nuevas de Pricing.
  const respondida = s.estado === "respondida";
  if (!elegida && !respondida && s.estado !== "borrador" && !enTrabajo(s.estado)) return null;

  return (
    <div className="space-y-2">
      <SectionHeading as="h3">{elegida ? "Opción elegida del tarifario" : "Opciones del tarifario"}</SectionHeading>
      {isLoading && <p role="status" className="text-body-sm text-muted-foreground">Consultando el tarifario…</p>}
      {isError && (
        s.estado === "borrador" && puedeElegir
          ? <p className="text-body-sm text-muted-foreground">Opciones del tarifario no disponibles.</p>
          : <ErrorStateInline title="No se pudo consultar el tarifario"
              message="Reintenta para recuperar las opciones."
              onRetry={() => void reintentar()} retrying={isFetching} />
      )}
      {opciones.length === 0 && !isLoading && !isError && (
        <EmptyStateInline message={mensajeSinTarifas(s.estado, puedeElegir)} />
      )}
      {!isError && opciones.map((t) => (
        <OpcionTarifarioCard key={t.id} tarifa={t}
          cargosFob={esFob ? cargosFob : []} cargosLocales={cargosLocales}
          puedeElegir={!elegida && !respondida && puedeElegir} busy={busy !== null} elegir={elegir}
          puedeCotizar={puedeCotizar && (!elegida || elegida === t.id) && !tarifasRespondidas?.has(t.id)}
          cotizar={cotizar} />
      ))}
    </div>
  );
}

interface CardProps {
  tarifa: TarifaTarifario;
  cargosFob: CargoTarifario[];
  cargosLocales: CargoTarifario[];
  puedeElegir: boolean;
  busy: boolean;
  elegir: (id: string) => Promise<boolean>;
  puedeCotizar: boolean;
  cotizar: (id: string) => Promise<void>;
}

function totalesConCargos(tarifa: TarifaTarifario, cargos: CargoTarifario[]): string[] {
  const monedaBase = tarifa.moneda || "USD";
  const acum = new Map<string, number>([[monedaBase, tarifa.flete_base]]);
  for (const c of cargos) {
    const moneda = c.moneda || monedaBase;
    acum.set(moneda, (acum.get(moneda) ?? 0) + c.monto);
  }
  return Array.from(acum.entries()).map(([moneda, total]) => formatCurrency(total, moneda));
}

function OpcionTarifarioCard({ tarifa: t, cargosFob, cargosLocales, puedeElegir, busy, elegir, puedeCotizar, cotizar }: CardProps) {
  const [confirmando, setConfirmando] = useState(false);
  const cargos = [
    ...cargosFob.filter((c) => c.entidad_id === t.agente?.id),
    ...cargosLocales.filter((c) => c.entidad_id === t.naviera?.id),
  ];
  const totales = cargos.length > 0 ? totalesConCargos(t, cargos) : null;
  return (
    <Card>
      <CardContent className="grid gap-2 p-4 text-body-sm md:grid-cols-4">
        <ResumenTarifa tarifa={t} />
        {cargos.map((c) => (
          <div key={c.id} className="md:col-span-2 text-muted-foreground">
            + {c.concepto}: {formatCurrency(c.monto, c.moneda)} {c.unidad ?? ""}
          </div>
        ))}
        {totales && (
          <div className="md:col-span-4 font-medium text-foreground">
            <span className="font-normal text-muted-foreground">Total estimado con cargos: </span>
            {totales.join(" + ")}
          </div>
        )}
        {(puedeElegir || puedeCotizar) && (
          <div className="flex flex-wrap items-center gap-2 md:col-span-4">
            {puedeElegir && !confirmando && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirmando(true)}>Usar esta opción</Button>
            )}
            {puedeElegir && confirmando && (
              <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted/40 px-2.5 py-1.5">
                <span className="text-label text-muted-foreground">Marcará la solicitud como respondida con esta tarifa.</span>
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    void elegir(t.id).finally(() => setConfirmando(false));
                  }}
                >
                  Confirmar opción
                </Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirmando(false)}>Cancelar</Button>
              </div>
            )}
            {puedeCotizar && (
              <Button size="sm" disabled={busy} onClick={() => void cotizar(t.id)}>Cotizar con esta opción</Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function PuertosTarifa({ tarifa: t }: Pick<CardProps, "tarifa">) {
  return (
    <div>
      <span className="text-muted-foreground">Puerto de origen: </span>{t.ruta?.origen?.name ?? "—"}<br />
      <span className="text-muted-foreground">Puerto de destino: </span>{t.ruta?.destino?.name ?? "—"}
    </div>
  );
}

function ResumenTarifa({ tarifa: t }: Pick<CardProps, "tarifa">) {
  return (
    <>
      <PuertosTarifa tarifa={t} />
      <div><span className="text-muted-foreground">Agente: </span>{t.agente?.nombre ?? "—"}<br /><span className="text-muted-foreground">Naviera: </span>{t.naviera?.name ?? "—"}</div>
      <div><span className="text-muted-foreground">Tipo de contenedor: </span>{t.tipo?.code ?? "—"}<br /><span className="text-muted-foreground">Flete base: </span>{formatCurrency(t.flete_base, t.moneda || "USD")}</div>
      <div><span className="text-muted-foreground">Vigencia hasta: </span>{t.vigente_hasta ? formatDate(t.vigente_hasta) : "—"}</div>
      {t.vigente_desde && t.vigente_desde > hoyMx() && <div className="font-medium text-warning-foreground">Inicia {formatDate(t.vigente_desde)}</div>}
      <NotasTarifa notas={t.notas} />
    </>
  );
}
