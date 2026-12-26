import { useAuth } from "@/lib/contexts/AuthContext";

/** Sólo identifica al operador actual por coincidencia de ID. Respeta el autor histórico de los demás eventos. */
export function useAutorEvento(id?: string | null) {
  const { user } = useAuth();
  if (!user || user.id !== id) return undefined;
  const nombre: unknown = user.user_metadata?.full_name;
  return (typeof nombre === "string" && nombre.trim()) || user.email || "Tú";
}
