/**
 * Página dedicada `/proformas`: listado completo de proformas con búsqueda,
 * filtros (Todas / Pendientes / Facturadas), paginación, export CSV y acción
 * "Marcar facturada". Reutiliza el componente <TabProformas/> que ya vive
 * dentro del módulo de Facturación para no duplicar lógica.
 *
 * v13.387.1 — Soporta `?estado=` para las bandejas del sidebar
 * (ej. "Por emitir" → /proformas?estado=aceptada).
 */
import { FileSpreadsheet } from "lucide-react";
import { useSearchParams } from "react-router";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import { TabProformas } from "@/features/facturacion/components/TabProformas";
import type { FiltroEstadoProforma } from "@/features/facturacion/hooks";
import { useDocumentTitle, usePermissions } from "@/hooks/shared";
import { hasRouteAccess } from "@/lib/access/roleRouteMatrix";
import { ESTADOS_UNIFICADOS } from "@/lib/domain/estadoUnificado";

const ESTADOS_VALIDOS: FiltroEstadoProforma[] = [
  "todas",
  ...ESTADOS_UNIFICADOS,
];

function parseEstado(valor: string | null): FiltroEstadoProforma {
  return ESTADOS_VALIDOS.find((e) => e === valor) ?? "todas";
}

export default function ProformasListado() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { role } = usePermissions();
  const canVerFacturacion = hasRouteAccess(role, "/facturacion");
  const estado = parseEstado(searchParams.get("estado"));
  const porEmitir = estado === "aceptada";
  const titulo = porEmitir ? "Proformas por emitir" : "Proformas";
  useDocumentTitle(titulo);

  const cambiarEstado = (value: FiltroEstadoProforma) => {
    const next = new URLSearchParams(searchParams);
    if (value === "todas") next.delete("estado");
    else next.set("estado", value);
    if (next.toString() !== searchParams.toString()) setSearchParams(next);
  };

  return (
    <PageContainer width="wide">
      <PageHeader
        icon={<FileSpreadsheet className="h-6 w-6 text-primary" />}
        title={titulo}
        description={
          porEmitir
            ? canVerFacturacion
              ? "Proformas aprobadas —por el cliente o internamente— que aún no se han convertido en factura."
              : "Proformas aprobadas —por el cliente o internamente— pendientes de facturación."
            : canVerFacturacion
              ? "Listado completo de proformas generadas. Filtra por estado, busca por número/expediente/cliente y convierte a factura."
              : "Listado completo de proformas generadas. Filtra por estado y busca por número, expediente o cliente."
        }
      />
      <TabProformas estadoControlado={{ value: estado, onChange: cambiarEstado }} />
    </PageContainer>
  );
}
