import { LogOut, ChevronUp } from "lucide-react";
import { NavLink } from "@/components/layout/NavLink";
import { useLocation } from "react-router";
import { useAuth } from "@/lib/contexts/AuthContext";
import { signOutWithFeedback } from "@/lib/auth/signOutWithFeedback";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarHeader,
  SidebarFooter,
  useSidebar,
  SidebarGroupLabel,
} from "@/components/ui/sidebar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { BrandLockup } from "@/components/layout/BrandLockup";
import { adminGroups } from "./adminSidebarGroups";

export function AdminSidebar() {
  const { state, isMobile, setOpenMobile } = useSidebar();
  const collapsed = state === "collapsed";
  const location = useLocation();
  const { user, signOut } = useAuth();

  const isActive = (path: string) => {
    if (path === "/admin") return location.pathname === "/admin";
    return location.pathname.startsWith(path);
  };

  const initials = (user?.email ?? "?").slice(0, 2).toUpperCase();

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="border-b border-sidebar-border p-4 group-data-[collapsible=icon]:p-2">
        {collapsed ? (
          <BrandLockup variant="icon" size="sm" />
        ) : (
          <BrandLockup variant="horizontal" size="sm" subtitle="Super Admin" />
        )}
      </SidebarHeader>

      <SidebarContent className="px-2 py-4">
        {adminGroups.map((group) => (
          <SidebarGroup key={group.label}>
            {!collapsed && (
              <SidebarGroupLabel className="px-3 py-2 text-overline text-sidebar-foreground/60">
                {group.label}
              </SidebarGroupLabel>
            )}
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => {
                  const active = isActive(item.url);
                  return (
                    <SidebarMenuItem key={item.title}>
                      <SidebarMenuButton
                        asChild
                        isActive={active}
                        tooltip={item.title}
                      >
                        <NavLink
                          to={item.url}
                          end={item.url === "/admin"}
                          aria-label={item.title}
                          onClick={() => { if (isMobile) setOpenMobile(false); }}
                          className="hover:bg-sidebar-accent/10 hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring data-[active=true]:bg-primary/10 data-[active=true]:text-primary data-[active=true]:font-medium data-[active=true]:border-l-2 data-[active=true]:border-primary"
                        >
                          <item.icon className="size-4" />
                          {!collapsed && <span>{item.title}</span>}
                        </NavLink>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>


      <SidebarFooter className="border-t border-sidebar-border p-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="w-full min-h-11 flex items-center gap-2 rounded-md px-2 py-2 hover:bg-sidebar-accent/10 hover:text-sidebar-foreground transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Menú de usuario"
            >
              <div className="h-7 w-7 rounded-full bg-primary/15 text-primary flex items-center justify-center text-body-sm font-semibold shrink-0">
                {initials}
              </div>
              {!collapsed && (
                <>
                  <div className="flex-1 min-w-0 text-left">
                    <div className="text-body-sm font-medium text-sidebar-foreground truncate">
                      {user?.email}
                    </div>
                    <div className="text-label text-sidebar-foreground/60">Super Admin</div>
                  </div>
                  <ChevronUp className="h-3.5 w-3.5 text-sidebar-foreground/60" />
                </>
              )}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-56">
            <DropdownMenuLabel className="truncate">{user?.email}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => { void signOutWithFeedback(signOut); }}
              className="text-destructive focus:bg-destructive/10 focus:text-destructive"
            >
              <LogOut className="size-4 mr-2" /> Cerrar sesión
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
