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
import { LogOut, User as UserIcon } from "lucide-react";
import { Link } from "react-router";

interface Props {
  initials: string;
  clienteName?: string | null;
  email?: string | null;
  onSignOut: () => void;
  perfilRoute?: string;
}

export function PortalUserMenu({ initials, clienteName, email, onSignOut, perfilRoute }: Props) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="px-1.5 sm:px-2 gap-2"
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
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={onSignOut}
          className="text-destructive focus:text-destructive focus:bg-destructive/10"
        >
          <LogOut className="h-4 w-4 mr-2" aria-hidden="true" /> Cerrar sesión
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
