import { memo } from "react";
import { useLocation } from "react-router";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  useSidebar,
} from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import {
  Collapsible,
  CollapsibleContent,
} from "@/components/ui/collapsible";
import { trackNavEvent } from "@/services/observability";
import { isActive, queriesHermanasDe, esExacto, type SidebarItem } from "@/components/layout/sidebarActivo";
import { SidebarGroupHeader } from "@/components/layout/SidebarGroupHeader";
import { SidebarMenuItemBlock } from "@/components/layout/SidebarMenuItemBlock";

export type { SidebarItem };

interface Props {
  label: string;
  items: SidebarItem[];
  collapsed: boolean;
  pathname: string;
  /** Rol efectivo del usuario (para tracking, opcional). */
  role?: string | null;
  /** ¿Está esta sección colapsada por preferencia del usuario? */
  isSectionCollapsed?: boolean;
  /** Alterna la sección colapsada. */
  onToggleSection?: (label: string) => void;
  /** Último grupo del menú: omite la línea divisoria final. */
  esUltimoGrupo?: boolean;
}


/**
 * Bloque memoizado de un grupo del sidebar. Evita reconstruir cada `renderGroup`
 * en cada navegación: solo el grupo cuyo `pathname` activo cambia se re-renderea.
 *
 * v13.319.0 (Etapa 3): añade
 *  - Tracking fire-and-forget de clicks (`trackNavEvent`).
 *  - Encabezado colapsable con memoria + auto-expansión si la ruta activa
 *    vive en la sección (regla de oro: nunca esconder dónde estás parado).
 */
function SidebarGroupBlockBase({
  label,
  items,
  collapsed,
  pathname,
  role,
  isSectionCollapsed = false,
  onToggleSection,
  esUltimoGrupo = false,

}: Props) {
  const { isMobile, setOpenMobile } = useSidebar();
  const { search } = useLocation();

  const hasActive = items.some((item) =>
    isActive(pathname, search, item.url, esExacto(items, item), queriesHermanasDe(items, item)),
  );

  const open = hasActive || !isSectionCollapsed;

  const handleNavigate = (item: SidebarItem) => {
    if (isMobile) setOpenMobile(false);
    trackNavEvent({
      source: "sidebar",
      item_url: item.url,
      item_title: item.title,
      section_label: label,
      role: role ?? null,
    });
  };

  const menu = (
    <SidebarGroupContent>
      <SidebarMenu>
        {items.map((item) => (
          <SidebarMenuItemBlock
            key={item.title}
            item={item}
            items={items}
            pathname={pathname}
            search={search}
            collapsed={collapsed}
            onNavigate={handleNavigate}
          />
        ))}
      </SidebarMenu>
    </SidebarGroupContent>
  );

  // Modo icon-only: sin colapsable y con cromo vertical mínimo (VB-49): los
  // títulos de grupo no se ven, así que el relleno y los márgenes amplios sólo
  // empujaban los últimos accesos fuera de la pantalla en 1280x720.
  if (collapsed) {
    return (
      <>
        {/* VIS-NAV-251-01: sin padding horizontal y con botones centrados, el
            scrollbar del riel (3rem) ya no recorta los iconos de 36px. */}
        <SidebarGroup className="py-0 px-0 [&_ul]:items-center">{menu}</SidebarGroup>
        {!esUltimoGrupo && <Separator className="my-1 mx-1" />}
      </>
    );
  }


  return (
    <>
      <SidebarGroup>
        <Collapsible open={open} onOpenChange={() => onToggleSection?.(label)}>
          <SidebarGroupHeader label={label} hasActive={hasActive} open={open} />
          <CollapsibleContent>{menu}</CollapsibleContent>
        </Collapsible>
      </SidebarGroup>
      {!esUltimoGrupo && <Separator className="my-2 mx-1" />}
    </>
  );
}

export const SidebarGroupBlock = memo(SidebarGroupBlockBase);
