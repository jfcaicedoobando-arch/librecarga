import { useState, useCallback, useEffect, useMemo } from "react";
import { NavLink, Outlet, useLocation } from "react-router";
import { Target, Activity, BarChart3, LayoutDashboard, Settings, Sun, ShieldCheck, Building2, UserRound, SlidersHorizontal, Gauge, Presentation, Handshake } from "lucide-react";
import { cn } from "@/lib/utils";
import { HorizontalScrollFades } from "@/components/shared/dataTable/HorizontalScrollFades";
import { useHorizontalScrollEdges } from "@/components/shared/dataTable/useHorizontalScrollEdges";
import { revelarElementoHorizontal } from "@/components/shared/utils/revelarElementoHorizontal";
import { Badge } from "@/components/ui/badge";
import { Hint } from "@/components/ui/hint";
import { useActividadesVencidasCount } from "@/features/crm/hooks";
import { useCrmHotkeys } from "@/features/crm/hooks";
import { usePermissions } from "@/hooks/shared";
import QuickAddMenu from "@/features/crm/components/QuickAddMenu";
import CrmCommandPalette from "@/features/crm/components/CrmCommandPalette";
import { tabsUnderlineTriggerClass } from "@/components/ui/tabs";

const TABS = [
  { to: "/crm/mi-dia", label: "Mi día", icon: Sun, end: false },
  { to: "/crm", label: "Resumen", icon: LayoutDashboard, end: true },
  { to: "/crm/empresas", label: "Empresas", icon: Building2, end: false },
  { to: "/crm/contactos", label: "Contactos", icon: UserRound, end: false },
  { to: "/crm/oportunidades", label: "Oportunidades", icon: Target, end: false },
  { to: "/crm/actividades", label: "Actividades", icon: Activity, end: false },
  { to: "/crm/higiene", label: "Higiene", icon: ShieldCheck, end: false },
  { to: "/crm/analitica", label: "Analítica", icon: BarChart3, end: false },
  { to: "/crm/reportes", label: "Reportes", icon: Presentation, end: false },
  { to: "/crm/brokers/solicitudes", label: "Brokers", icon: Handshake, end: false },
];

export default function CrmLayout() {
  const { pathname } = useLocation();
  const { ref: navRef, ...scrollEdges } = useHorizontalScrollEdges<HTMLElement>();

  useEffect(() => {
    const nav = navRef.current;
    const enlace = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (nav && enlace) revelarElementoHorizontal(nav, enlace);
  }, [navRef, pathname]);

  const { data: vencidas = 0 } = useActividadesVencidasCount();
  const {
    canConfigurarCrm, canCrearLead, canCrearOportunidad, canCrearActividad,
    canGestionarLeadsEnLote, isSuperAdmin,
  } = usePermissions();
  // El botón "Nuevo" sólo existe si al menos un alta es realmente posible.
  const puedeAlgunaAlta =
    canCrearLead || canCrearOportunidad || canCrearActividad || canGestionarLeadsEnLote;
  const [openTrigger, setOpenTrigger] = useState(0);
  const [dialogTrigger, setDialogTrigger] = useState<{ kind: "lead" | "oportunidad" | "actividad"; n: number } | undefined>(undefined);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const noop = useCallback(() => {}, []);
  const handlers = useMemo(
    () => ({
      onOpenQuick: puedeAlgunaAlta ? () => setOpenTrigger((n) => n + 1) : noop,
      onNewLead: canCrearLead ? () => setDialogTrigger((p) => ({ kind: "lead" as const, n: (p?.n ?? 0) + 1 })) : noop,
      onNewOportunidad: canCrearOportunidad ? () => setDialogTrigger((p) => ({ kind: "oportunidad" as const, n: (p?.n ?? 0) + 1 })) : noop,
      onNewActividad: canCrearActividad ? () => setDialogTrigger((p) => ({ kind: "actividad" as const, n: (p?.n ?? 0) + 1 })) : noop,
      onOpenPalette: () => setPaletteOpen(true),
    }),
    [puedeAlgunaAlta, canCrearLead, canCrearOportunidad, canCrearActividad, noop],
  );
  useCrmHotkeys(handlers);

  return (
    <div className="flex flex-col h-full">
      {/* v13.424.0 — Se eliminó el encabezado "CRM" duplicado: el breadcrumb del
          shell ya indica el módulo y cada ruta hija trae su propio PageHeader.
          Antes se veían dos títulos apilados ("CRM" + "Resumen ejecutivo"). */}
      <div className="border-b bg-background">
        {/* E-5 (auditoría 2026-08-24): en móvil el botón "Nuevo" se encimaba con
            los sub-tabs porque ambos compartían una sola fila fija. Ahora el
            layout apila tabs y acciones en columnas <sm y las acciones quedan
            en su propia franja, sin overlap. */}
        <div className="flex flex-col 2xl:flex-row 2xl:items-center gap-0 px-2 sm:px-6 2xl:h-11">
          <div className="relative flex-1 min-w-0 overflow-hidden">
          <nav ref={navRef}
            className="flex items-center gap-1 overflow-x-auto h-11 -mb-px pr-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            aria-label="Secciones del CRM"
          >
            {TABS.map((t) => {
              const showBadge = t.to === "/crm/actividades" && vencidas > 0;
              return (
                <NavLink
                  key={t.to}
                  to={t.to}
                  end={t.end}
                  className={({ isActive }) =>
                    cn(
                      tabsUnderlineTriggerClass,
                      "h-11 pb-0 gap-2 shrink-0",
                      isActive ? "text-foreground" : "text-muted-foreground",
                    )
                  }
                >
                  <t.icon className="h-4 w-4" />
                  {t.label}
                  {showBadge && (
                    <Badge variant="destructive" className="h-5 min-w-5 px-1 text-label font-bold rounded-full">
                      {vencidas > 99 ? "99+" : vencidas}
                    </Badge>
                  )}
                </NavLink>
              );
            })}
          </nav>
          <HorizontalScrollFades {...scrollEdges} />
          </div>
          <div className="flex items-center justify-end gap-2 shrink-0 py-1 2xl:py-0 2xl:pl-2 border-t 2xl:border-t-0 2xl:border-l border-border/60">
            {puedeAlgunaAlta && <QuickAddMenu openTrigger={openTrigger} dialogTrigger={dialogTrigger} />}
            {/* Ola 6 (O6.3): el ícono de configuración sigue el mismo permiso
                que la ruta /crm/configuracion (admin del tenant + gerente
                comercial), no el permiso amplio de edición del CRM. */}
            {isSuperAdmin && (
              <Hint label="Propiedades del CRM">
                <NavLink
                  to="/crm/propiedades"
                  className={({ isActive }) =>
                    cn(
                      "inline-flex items-center justify-center h-11 w-11 sm:h-9 sm:w-9 rounded-md text-body transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                      isActive ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-muted",
                    )
                  }
                  aria-label="Propiedades"
                >
                  <SlidersHorizontal className="size-4" />
                </NavLink>
              </Hint>
            )}
            {isSuperAdmin && (
              <Hint label="Puntaje A/B/C">
                <NavLink
                  to="/crm/puntaje"
                  className={({ isActive }) =>
                    cn(
                      "inline-flex items-center justify-center h-11 w-11 sm:h-9 sm:w-9 rounded-md text-body transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                      isActive ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-muted",
                    )
                  }
                  aria-label="Puntaje"
                >
                  <Gauge className="size-4" />
                </NavLink>
              </Hint>
            )}
            {canConfigurarCrm && (
              <Hint label="Configuración del CRM">
                <NavLink
                  to="/crm/configuracion"
                  className={({ isActive }) =>
                    cn(
                      "inline-flex items-center justify-center h-11 w-11 sm:h-9 sm:w-9 rounded-md text-body transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                      isActive
                        ? "bg-primary/10 text-primary"
                        : "text-muted-foreground hover:text-foreground hover:bg-muted",
                    )
                  }
                  aria-label="Configuración"
                >
                  <Settings className="size-4" />
                </NavLink>
              </Hint>
            )}
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-auto">
        <Outlet />
      </div>
      <CrmCommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  );
}
