import { memo } from "react";
import { Building2, LogOut } from "lucide-react";
import { useOrganization } from "@/lib/contexts/OrganizationContext";
import { Button } from "@/components/ui/button";

/**
 * Aviso de contexto para el super admin de Libre Carga: el super admin NO
 * pertenece a ninguna organización, así que cuando entra a un tenant (cliente)
 * se muestra este banner persistente con salida rápida.
 */
function TenantContextBannerBase() {
  const { isSuperAdmin, organization, clearActiveOrganization } = useOrganization();

  if (!isSuperAdmin || !organization) return null;

  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-2 border-b border-warning/40 bg-warning/10 dark:bg-warning/15 px-3 py-2 sm:py-1.5 text-label text-foreground sm:px-6"
    >
      <Building2 className="h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
      <span className="min-w-0">
        Estás viendo la organización <strong>{organization.nombre}</strong> como administrador de la plataforma.
      </span>
      <Button
        variant="outline"
        size="sm"
        className="ml-auto min-h-9 gap-1.5 text-label shrink-0"
        onClick={clearActiveOrganization}
      >
        <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
        Salir del tenant
      </Button>
    </div>
  );
}

export const TenantContextBanner = memo(TenantContextBannerBase);
