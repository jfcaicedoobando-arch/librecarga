/**
 * Página de inicio del Portal del Agente. Muestra KPIs simples y atajos.
 * v13.226.0 (Lote 6): migrado a `KpiCard` compartido + Title Case + icon en PageHeader.
 */
import { Card } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertTriangle, FileSpreadsheet, ShieldCheck, Ship, ClipboardCheck, Clock, LayoutDashboard } from "lucide-react";
import { Link } from "react-router";
import { PageHeader } from "@/components/shared/PageHeader";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { KpiCard } from "@/components/shared/KpiCard";
import { useAgenteContext, useAgenteTarifas, useAgenteEmbarques } from "@/features/portal-agente/hooks";
import { ESTADOS_ACTIVOS } from "@/features/embarques/constants/embarqueConstants";
import { ROUTES } from "@/constants/routes";
import { diffDiasCalendario } from "@/lib/date/dateOnly";
import { todayLocalISO } from "@/lib/date/today";
import { useDocumentTitle } from "@/hooks/shared";
import { esTarifaUsableEn } from "@/features/costeo";

export default function AgenteInicio() {
  useDocumentTitle("Portal agente");
  const { data: ctx } = useAgenteContext();
  const consultaTarifas = useAgenteTarifas();
  const consultaEmbarques = useAgenteEmbarques();
  const tarifas = consultaTarifas.data ?? [];
  const embarques = consultaEmbarques.data ?? [];
  const valorTarifas = (cantidad: number) => consultaTarifas.isError ? "—" : cantidad;

  const hoy = todayLocalISO();
  const vigentes = tarifas.filter((t) => esTarifaUsableEn(t, hoy)).length;
  const borradores = tarifas.filter((t) => t.estado_aprobacion === "borrador").length;
  const rechazadas = tarifas.filter((t) => t.estado_aprobacion === "rechazada").length;
  const en30 = tarifas.filter((t) => {
    if (!esTarifaUsableEn(t, hoy)) return false;
    const diff = diffDiasCalendario(hoy, t.vigente_hasta);
    return diff >= 0 && diff <= 30;
  }).length;
  // B-094: "activos" excluye Cerrado/Cancelado/Borrador — constante canónica.
  const embarquesActivos = embarques.filter((e) =>
    (ESTADOS_ACTIVOS as readonly string[]).includes(e.estado),
  ).length;

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<LayoutDashboard className="h-6 w-6 text-accent" aria-hidden="true" />}
        title="Inicio"
        description={`Bienvenido, ${ctx?.agenteNombre ?? "agente"}. Desde aquí puedes mantener tus tarifas marítimas y tu carta garantía siempre al día.`}
      />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <KpiCard icon={ClipboardCheck} label="Tarifas vigentes" value={valorTarifas(vigentes)} loading={consultaTarifas.isLoading} />
        <KpiCard icon={FileSpreadsheet} label="Borradores pendientes" value={valorTarifas(borradores)} variant={!consultaTarifas.isError && borradores > 0 ? "warning" : "default"} loading={consultaTarifas.isLoading} />
        <KpiCard icon={Clock} label="Vencen en 30 días" value={valorTarifas(en30)} variant={!consultaTarifas.isError && en30 > 0 ? "warning" : "default"} loading={consultaTarifas.isLoading} />
        <KpiCard icon={Ship} label="Embarques activos" value={consultaEmbarques.isError ? "—" : embarquesActivos} loading={consultaEmbarques.isLoading} />
      </div>

      {consultaTarifas.isError && (
        <ErrorStateInline title="No se pudieron consultar las tarifas" message="Reintenta para recuperar los indicadores de tarifas." onRetry={() => void consultaTarifas.refetch()} retrying={consultaTarifas.isFetching} />
      )}
      {consultaEmbarques.isError && (
        <ErrorStateInline title="No se pudieron consultar los embarques" message="Reintenta para confirmar tus embarques activos." onRetry={() => void consultaEmbarques.refetch()} retrying={consultaEmbarques.isFetching} />
      )}

      {!consultaTarifas.isError && rechazadas > 0 && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" aria-hidden />
          <AlertTitle>Tarifas rechazadas</AlertTitle>
          <AlertDescription className="space-y-2">
            <p className="text-sm">
              Tienes <strong>{rechazadas}</strong> tarifa(s) rechazada(s) por operaciones.
              <Link to={`${ROUTES.AGENTE_TARIFAS}?estado=rechazadas`} className="text-accent ml-1 underline">Revisarlas</Link>
            </p>
            <ul className="text-xs space-y-1 list-disc pl-5">
              {tarifas
                .filter((t) => t.estado_aprobacion === "rechazada")
                .slice(0, 3)
                .map((t) => (
                  <li key={t.id}>
                    <strong>{t.puerto_origen_nombre} → {t.puerto_destino_nombre}</strong>
                    {t.motivo_rechazo ? `: ${t.motivo_rechazo}` : ""}
                  </li>
                ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <QuickLink to={ROUTES.AGENTE_TARIFAS} icon={<FileSpreadsheet className="h-5 w-5" aria-hidden="true" />} title="Mis tarifas" desc="Captura o actualiza tus tarifas marítimas. Quedan en borrador hasta que operaciones las aprueba." />
        <QuickLink to={ROUTES.AGENTE_GARANTIAS} icon={<ShieldCheck className="h-5 w-5" aria-hidden="true" />} title="Carta garantía" desc="Sube tu carta garantía y mantén el tabulador de demoras actualizado." />
        <QuickLink to={ROUTES.AGENTE_EMBARQUES} icon={<Ship className="h-5 w-5" aria-hidden="true" />} title="Mis embarques" desc="Consulta los embarques donde estás asignado como agente." />
      </div>
    </div>
  );
}

function QuickLink({
  to, icon, title, desc,
}: { to: string; icon: React.ReactNode; title: string; desc: string }) {
  return (
    <Link to={to} className="block rounded-lg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
      <Card className="p-4 hover:bg-muted/40 transition-colors h-full">
        <div className="flex items-center gap-2 text-accent">{icon}<span className="font-medium">{title}</span></div>
        <p className="text-xs text-muted-foreground mt-2">{desc}</p>
      </Card>
    </Link>
  );
}
