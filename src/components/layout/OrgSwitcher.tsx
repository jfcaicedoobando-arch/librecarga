import { memo, useCallback } from "react";
import { useNavigate } from "react-router";
import { useOrganization } from "@/lib/contexts/OrganizationContext";
import { Building2, ChevronDown, ShieldCheck } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";

function OrgSwitcherBase({ collapsed }: { collapsed?: boolean }) {
  const { organization, organizations, setActiveOrganization, clearActiveOrganization, isSuperAdmin } =
    useOrganization();

  const navigate = useNavigate();

  // Ola C · #17: al cambiar de tenant, la ruta actual puede apuntar al detalle
  // de un registro de la organización anterior (404 o error de permisos).
  // Analogía: cambias de archivero, así que volvemos al índice, no a la gaveta
  // que ya no existe.
  const cambiarA = useCallback(
    async (id: string) => {
      if (await setActiveOrganization(id)) navigate("/inicio", { replace: true });
    },
    [setActiveOrganization, navigate],
  );
  const salirATablero = useCallback(async () => {
    if (await clearActiveOrganization()) navigate("/admin", { replace: true });
  }, [clearActiveOrganization, navigate]);

  if (!isSuperAdmin || organizations.length === 0) return null;

  const items = (
    <>
      <DropdownMenuItem
        onClick={salirATablero}
        className={!organization ? "bg-accent text-accent-foreground font-medium" : ""}
      >
        <ShieldCheck className="h-4 w-4 mr-2" aria-hidden="true" />
        Plataforma · Libre Carga
      </DropdownMenuItem>
      {organizations.map((org) => (
        <DropdownMenuItem
          key={org.id}
          onClick={() => cambiarA(org.id)}
          className={org.id === organization?.id ? "bg-accent text-accent-foreground font-medium" : ""}
        >
          <Building2 className="h-4 w-4 mr-2" aria-hidden="true" />
          {org.nombre}
        </DropdownMenuItem>
      ))}
    </>
  );

  if (collapsed) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="w-full" aria-label="Cambiar de organización">
            {organization ? <Building2 className="h-4 w-4" aria-hidden="true" /> : <ShieldCheck className="h-4 w-4" aria-hidden="true" />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="start">
          {items}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="w-full text-left px-1 py-0.5 rounded-sm hover:bg-sidebar-accent/40 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-sidebar-ring"
        aria-label="Cambiar de organización"
      >
        <div className="text-2xs font-medium uppercase tracking-wider text-sidebar-foreground/75">
          {organization ? "Organización" : "Contexto"}
        </div>
        <div className="flex items-center gap-1.5 text-body font-semibold text-sidebar-foreground/95">
          {organization ? (
            <Building2 className="h-3.5 w-3.5 shrink-0 text-sidebar-foreground/75" aria-hidden="true" />
          ) : (
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-sidebar-foreground/75" aria-hidden="true" />
          )}
          <span className="truncate flex-1">{organization?.nombre ?? "Plataforma · Libre Carga"}</span>
          <ChevronDown className="h-3 w-3 shrink-0 text-sidebar-foreground/75" aria-hidden="true" />
        </div>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        {items}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}


export const OrgSwitcher = memo(OrgSwitcherBase);
