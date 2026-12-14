import { z } from "zod";

const id = z.string().min(1);
const opcional = z.string().nullish();

export const correosPortal = z.array(z.object({ id, email: z.string() }));
export const nombresDirectorio = z.array(z.object({ id, full_name: opcional.transform((v) => v ?? null) }));
export const usuarioDisponible = z.object({ id, email: z.string(), full_name: opcional });
export const usuarioDirectorio = usuarioDisponible.extend({
  created_at: z.string().optional(), last_sign_in_at: opcional,
  email_confirmed_at: opcional, banned_until: opcional,
});
export type ListUsersRow = z.infer<typeof usuarioDirectorio>;

export const usuariosCliente = z.array(z.object({
  id, user_id: id, cliente_id: id, organization_id: id, email: z.string(),
  created_at: z.string().nullable(), last_sign_in_at: z.string().nullable(),
  email_confirmed_at: z.string().nullable(),
}));
