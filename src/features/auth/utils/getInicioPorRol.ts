import type { AppRole } from "@/types/appRole";

export function getInicioPorRol(role: AppRole | null | undefined): string {
  switch (role) {
    case "cliente":
      return "/portal";
    case "agente_carga":
      return "/agente";
    case "broker":
      return "/broker";
    case "super_admin":
      return "/admin";
    default:
      return "/inicio";
  }
}
