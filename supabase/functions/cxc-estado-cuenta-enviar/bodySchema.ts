import { z } from 'npm:zod@4.6.7';
import { cxcEmail, cxcGuid } from '../_shared/cxcInputValidation.ts';

const fechaOpcional = z.preprocess(
  (valor) => typeof valor === "string" && !valor.trim() ? null : valor,
  z.iso.date().optional().nullable(),
);

export const BodySchema = z.object({
  cliente_id: cxcGuid(),
  solicitud_id: cxcGuid().optional(),
  periodo: z.string().max(100).optional().nullable(),
  contacto_email: cxcEmail().optional().nullable(),
  mensaje: z.string().max(2000).optional().nullable(),
  fecha_desde: fechaOpcional,
  fecha_hasta: fechaOpcional,
});

export type EstadoCuentaInput = z.infer<typeof BodySchema>;
