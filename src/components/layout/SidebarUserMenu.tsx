import { useState } from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ChevronUp, LogOut, Sun, Moon, KeyRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { CambiarPasswordDialog } from "@/components/shared/dialogs/CambiarPasswordDialog";

interface Props {
  email: string;
  /** VB-42: nombre completo (user_metadata.full_name); si existe se muestra
   *  como primer renglón y el email pasa a segundo renglón con tooltip. */
  displayName?: string | null;
  initials: string;
  roleLabel: string;
  collapsed: boolean;
  theme: "dark" | "light";
  onToggleTheme: () => void;
  onSignOut: () => void;
}

export function SidebarUserMenu({
  email,
  displayName,
  initials,
  roleLabel,
  collapsed,
  theme,
  onToggleTheme,
  onSignOut,
}: Props) {
  const [cambiarPass, setCambiarPass] = useState(false);
  const identity = displayName || email;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={cn(
              "flex min-h-11 items-center gap-2 w-full rounded-md p-2 text-left",
              "hover:bg-sidebar-accent/15 transition-colors",
              "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-sidebar-ring",
              collapsed && "justify-center p-1.5",
            )}
            aria-label={identity ? `Menú de usuario: ${identity}` : "Menú de usuario"}
          >
            <Avatar aria-hidden="true" className="h-8 w-8 shrink-0 ring-1 ring-sidebar-border">
              <AvatarFallback className="bg-muted text-foreground text-label font-semibold">
                {initials}
              </AvatarFallback>
            </Avatar>
            {!collapsed && (
              <>
                <span className="flex-1 min-w-0 block">
                  {displayName && (
                    <span className="block text-label font-medium text-sidebar-foreground truncate leading-tight">
                      {displayName}
                    </span>
                  )}
                  <span
                    className={cn(
                      "block truncate leading-tight",
                      displayName
                        ? "text-label text-sidebar-foreground/80"
                        : "text-label font-medium text-sidebar-foreground",
                    )}
                  >
                    {email}
                  </span>
                  {roleLabel && (
                    <span className="block text-label text-sidebar-foreground/80 truncate">
                      {roleLabel}
                    </span>
                  )}
                </span>
                <ChevronUp className="h-4 w-4 text-sidebar-foreground/75 shrink-0" aria-hidden="true" />
              </>
            )}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side={collapsed ? "right" : "top"}
          align={collapsed ? "start" : "end"}
          className="w-56"
        >
          <DropdownMenuLabel className="font-normal">
            <div className="flex flex-col gap-0.5">
              <span className="text-label font-medium truncate">{email}</span>
              {roleLabel && <span className="text-label text-muted-foreground">{roleLabel}</span>}
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={onToggleTheme}>
            {theme === "dark" ? <Sun className="mr-2 size-4" aria-hidden="true" /> : <Moon className="mr-2 size-4" aria-hidden="true" />}
            {theme === "dark" ? "Modo claro" : "Modo oscuro"}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setCambiarPass(true)}>
            <KeyRound className="mr-2 size-4" aria-hidden="true" /> Cambiar contraseña
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={onSignOut}
            className="text-destructive focus:bg-destructive/10 focus:text-destructive"
          >
            <LogOut className="mr-2 size-4" aria-hidden="true" /> Cerrar sesión
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <CambiarPasswordDialog
        open={cambiarPass}
        onOpenChange={setCambiarPass}
        method="SIDEBAR_CAMBIAR_PASSWORD"
      />
    </>
  );
}
