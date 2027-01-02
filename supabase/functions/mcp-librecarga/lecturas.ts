import { comercial } from "./comercial.ts";
import { margen } from "./margen.ts";
import { alertas } from "./alertas.ts";
import { cotejo } from "./cotejo.ts";
import { remesa } from "./remesa.ts";
import { cartera } from "./cartera.ts";
import { excepciones } from "./excepciones.ts";
import { facturacion } from "./bandejas.ts";
import { solicitudes } from "./solicitudes.ts";
import { lecturasAuditoria } from "./auditoriaEmbarques.ts";
import { lecturasFusion } from "./auditoriaDocumentos.ts";
import { auditarFiscalEmbarque, conciliarEmbarque } from "./auditoriaFinanciera.ts";
import { z } from "npm:zod@4.6.7";
import type { Invoke, RespuestaHerramienta } from "./handler.ts";
import { falloCuota } from "./cuota.ts";

type Data = Record<string, unknown>;
export type Permiso = { modular: boolean; nombres: readonly string[]; revision?: string };
export type Lector = {
  name: string;
  description: string;
  schema: z.ZodType<Data>;
  salida: (respuesta: Data, base: string) => Data;
};

export function permiso(data?: Data | null): Permiso {
  const modular = data?.modular === true;
  const revision = z.uuid().safeParse(data?.revisionLecturas);
  const nombres = z.array(z.string()).safeParse(data?.lecturas);
  if (!revision.success || !nombres.success) return { modular, nombres: [] };
  return { modular, nombres: nombres.data, revision: revision.data };
}

// Para conexiones limitadas no se publica el alias ni otro texto libre.
const cuentas: Lector = {
  name: "lc_cuentas",
  description: "Cuentas activas enmascaradas, sin movimientos ni información del titular.",
  schema: z.strictObject({}),
  salida: (r) => z.object({
    cuentas: z.array(z.object({
      id: z.uuid(), moneda: z.string().regex(/^[A-Z]{3}$/), ultimos: z.string().regex(/^\d{0,4}$/),
    })),
  }).parse(r),
};

const lectores: readonly Lector[] = [
  cuentas, excepciones, facturacion, solicitudes, cartera, remesa, cotejo, alertas, margen, comercial,
  ...lecturasAuditoria, ...lecturasFusion, conciliarEmbarque, auditarFiscalEmbarque,
];

export function habilitadas(p: Permiso) {
  return lectores.filter(t => p.nombres.includes(t.name) && (p.modular || t.name !== "lc_cuentas"));
}

export function descriptores(p: Permiso) {
  return habilitadas(p).map(t => ({
    name: t.name,
    description: t.description,
    inputSchema: z.toJSONSchema(t.schema, { target: "draft-7", io: "input" }),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true,
      openWorldHint: t.name === "lc_cotejo_contable" || t.name === auditarFiscalEmbarque.name },
  }));
}

export async function consultar(
  lector: Lector, filtros: Data, { lecturas: p, invoke, digest, base }: {
    lecturas: Permiso; invoke: Invoke; digest: string; base: string;
  },
): Promise<RespuestaHerramienta> {
  const r = await invoke(digest, "lectura", { nombre: lector.name, filtros, revision: p.revision });
  if (r.error || !r.data || r.data.error) return falloCuota(r) ?? { error: r.error ?? r.data?.error ?? "MCP_DATOS" };
  // Una autorización o selección de empresa puede cambiar durante el cálculo.
  // Volver a pedir el contexto antes de entregar el resultado evita reutilizarlo.
  await invoke(digest, "conectado", {}).catch(() => undefined);
  const ctx = await invoke(digest, "contexto", {});
  const vigente = permiso(ctx.data);
  if (ctx.error || vigente.revision !== p.revision || !vigente.nombres.includes(lector.name)) {
    return { error: "MCP_ACCESO" };
  }
  try {
    return { salida: lector.salida(r.data, base) };
  } catch {
    return { error: "MCP_DATOS" };
  }
}
