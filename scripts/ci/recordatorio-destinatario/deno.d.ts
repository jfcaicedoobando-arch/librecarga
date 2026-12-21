// El adaptador Deno y su doble de prueba importan el mismo SDK con dos especificadores.
declare module "npm:@supabase/supabase-js@2.120.1" {
  export type { SupabaseClient } from "@supabase/supabase-js";
}
