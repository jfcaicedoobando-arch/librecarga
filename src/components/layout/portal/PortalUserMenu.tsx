import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { KeyRound, LogOut, User as UserIcon } from "lucide-react";
import { Link } from "react-router";

interface Props {
  initials: string;
  clienteName?: string | null;
  email?: string | null;
  onSignOut: () => void;
  perfilRoute?: string;
  onChangePassword?: () => void;
}

export function PortalUserMenu({
  initials,
  clienteName,
  email,
  onSignOut,
  perfilRoute,
  onChangePassword,
}: Props) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="min-h-11 min-w-11 px-1.5 sm:px-2 gap-2 md:min-h-9 md:min-w-0"
          aria-label="Menú de usuario"
        >
          <Avatar aria-hidden="true" className="h-7 w-7">
            <AvatarFallback className="bg-primary text-primary-foreground text-label font-semibold">
              {initials}
            </AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="flex flex-col gap-0.5">
          {clienteName && (
            <span className="text-body font-semibold leading-tight">{clienteName}</span>
          )}
          <span className="text-label font-normal text-muted-foreground truncate">
            {email}
          </span>
        </DropdownMenuLabel>
        {perfilRoute && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link to={perfilRoute}>
                <UserIcon className="size-4 mr-2" aria-hidden="true" /> Mi perfil
              </Link>
            </DropdownMenuItem>
          </>
        )}
        {onChangePassword && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onChangePassword}>
              <KeyRound className="size-4 mr-2" aria-hidden="true" /> Cambiar contraseña
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={onSignOut}
          className="text-destructive focus:text-destructive focus:bg-destructive/10"
        >
          <LogOut className="size-4 mr-2" aria-hidden="true" /> Cerrar sesión
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
