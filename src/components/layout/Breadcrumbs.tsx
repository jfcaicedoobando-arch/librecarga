import { Link, useLocation } from "react-router";
import { ChevronRight } from "lucide-react";
import { memo, useMemo } from "react";
import { useBreadcrumbLabels } from "@/lib/contexts/BreadcrumbContext";
import { Hint } from "@/components/shared/Hint";

/**
 * Mapa de segmentos de ruta → etiqueta visible.
 * Para segmentos dinámicos (ids/uuids/expedientes), se muestran tal cual
 * truncados; el detalle de la entidad se mostrará en el header de la página
 * (no es responsabilidad del breadcrumb resolver el nombre).
 */
const SEGMENT_LABELS: Record<string, string> = {
  "": "Inicio",
  inicio: "Inicio",
  embarques: "Embarques",
  cotizaciones: "Cotizaciones",
  clientes: "Clientes",
  proveedores: "Proveedores",
  compras: "Compras",
  agentes: "Agentes",
  facturacion: "Facturación",
  proformas: "Proformas",
  // UX-02/UX-03: nombres de negocio, no segmentos crudos.
  cartera: "Cobranza",
  cobranza: "Cobranza",
  "por-capturar": "Por capturar",
  "por-aprobar": "Por aprobar",
  "por-pagar": "Por pagar",
  "notas-credito": "Notas de crédito",
  aging: "Antigüedad",
  anticipos: "Anticipos",
  "buzon-facturas": "Buzón de facturas",
  refacturacion: "Refacturación",
  operaciones: "Operaciones",

  reportes: "Reportes",
  rentabilidad: "Rentabilidad",
  bitacora: "Bitácora",
  usuarios: "Usuarios",
  configuracion: "Configuración",
  integraciones: "Integraciones",
  mcp: "Asistentes de IA y MCP",
  admin: "Admin",
  organizaciones: "Organizaciones",
  portal: "Portal",
  facturas: "Facturas",
  nuevo: "Nuevo",
  nueva: "Nueva",
  editar: "Editar",
  // CRM
  crm: "CRM",
  "mi-dia": "Mi día",
  leads: "Leads",
  oportunidades: "Oportunidades",
  actividades: "Actividades",
  analitica: "Analítica",
  // Utilidad / finanzas
  profit: "Utilidad",
  dashboard: "Dashboard",
  ejecutivo: "Ejecutivo",
  "estado-resultados": "Estado de Resultados",
  proyeccion: "Proyección",
  presupuesto: "Presupuesto",
  comisiones: "Comisiones",
  // Tesorería / CxP
  tesoreria: "Tesorería",
  cuentas: "Cuentas",
  flujo: "Flujo",
  conciliacion: "Conciliación",
  "estado-cuenta": "Estado de cuenta",
  pagos: "Pagos",
  "pagos-programados": "Pagos programados",
  cxp: "CxP",
  // Costeo
  costeo: "Costeo",
  rutas: "Rutas",
  tarifas: "Tarifas",
  buscar: "Buscar",
  buzon: "Buzón",
  "demoras-venta": "Demoras / Venta",
  // Catálogos / dev
  catalogos: "Catálogos",
  navieras: "Navieras",
  puertos: "Puertos",
  contenedores: "Contenedores",
  dev: "Dev",
  diagnostico: "Diagnóstico",
  papelera: "Papelera",
  planes: "Planes",
  idempotencia: "Idempotencia",
  auditoria: "Auditoría",
  ayuda: "Ayuda",
  sentry: "Sentry",
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Trunca segmentos largos (uuids, expedientes) para que el breadcrumb
 * no rompa el layout. Mantiene los primeros 14 caracteres.
 * Aplica Title Case a segmentos alfabéticos (p.ej. "compras" → "Compras")
 * para homogeneizar con `SEGMENT_LABELS`. Deja intactos códigos con dígitos
 * o guiones porque suelen ser identificadores (expedientes, refs).
 */
function formatDynamicSegment(seg: string): string {
  const hasDigits = /\d/.test(seg);
  const looksAlpha = /^[a-záéíóúñü-]+$/i.test(seg);
  if (looksAlpha && !hasDigits) {
    // Title Case simple respetando guiones ("mi-dia" → "Mi-Dia" no aplica; sólo tokens alfa puros).
    const lower = seg.toLowerCase();
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  }
  if (seg.length <= 18) return seg;
  return `${seg.slice(0, 14)}…`;
}

interface Crumb {
  label: string;
  to: string;
  isLast: boolean;
}

function BreadcrumbsBase() {
  const { pathname } = useLocation();
  const dynamicLabels = useBreadcrumbLabels();

  const crumbs: Crumb[] = useMemo(() => {
    const parts = pathname.split("/").filter(Boolean);
    if (parts.length === 0) {
      return [{ label: "Inicio", to: "/", isLast: true }];
    }
    let acc = "";
    const trail = parts.map((part) => {
      acc += `/${part}`;
      const known = acc === "/reportes/cartera" ? "Cartera y antigüedad" : SEGMENT_LABELS[part];
      const to = acc === "/proveedores" ? "/compras/proveedores" : acc;
      const dynamic = dynamicLabels[part];
      // Para UUIDs aún no resueltos, mostrar "…" en vez del UUID truncado
      // (evita el flash visual de "009ba3b0-ab4b-…" mientras carga el detalle).
      const fallback = UUID_RE.test(part) ? "…" : formatDynamicSegment(part);
      return { label: known ?? dynamic ?? fallback, to };
    });
    // VB-24: anteponer la raíz "Inicio" para que las páginas de primer nivel
    // (p. ej. /bitacora, a donde redirige la ruta legacy /sistema/bitacora)
    // no queden con una miga huérfana sin contexto de navegación.
    const all = parts[0] === "inicio" ? trail : [{ label: "Inicio", to: "/inicio" }, ...trail];
    return all.map((c, i) => ({ ...c, isLast: i === all.length - 1 }));
  }, [pathname, dynamicLabels]);

  return (
    <nav aria-label="Migas de pan" className="min-w-0 flex-1">
      <ol className="flex items-center gap-1.5 text-body overflow-hidden">
        {crumbs.map((c, i) => (
          <li key={`${c.to}-${i}`} className="flex items-center gap-1.5 min-w-0">
            {i > 0 && (
              <ChevronRight
                aria-hidden="true"
                className="h-3.5 w-3.5 text-muted-foreground/60 shrink-0"
              />
            )}
            {c.isLast ? (
              <Hint label={c.label}>
                <span
                  className="font-medium text-foreground truncate"
                  aria-current="page"
                >
                  {c.label}
                </span>
              </Hint>
            ) : (
              <Hint label={c.label}>
                <Link
                  to={c.to}
                  className="inline-flex min-h-11 md:min-h-0 items-center text-muted-foreground hover:text-foreground transition-colors truncate rounded-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {c.label}
                </Link>
              </Hint>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export const Breadcrumbs = memo(BreadcrumbsBase);
