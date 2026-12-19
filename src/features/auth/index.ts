import type { AppRole } from "@/types/appRole";
import { getInicioPorRol as resolveInicioPorRol } from "./utils/getInicioPorRol";

export function getInicioPorRol(role: AppRole | null | undefined): string {
  return resolveInicioPorRol(role);
}
